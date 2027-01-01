import type { Page, Route } from '@playwright/test';
import { WEEKEND } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, started, test } from '../e2e/support';
import { reader, signIn, type SampleUser } from './session';
// @ts-expect-error a plain Node file, loaded as it is before the app's server starts
import day from './updates-day.cjs';

/**
 * What a new friend meets in the first two weeks and nothing else pictures: joining (join-in-five-v3.html), the same
 * import later from Portfolio (logos-v3.html), Updates with no US session on (updates-one-read-b-v3.html, frame 5) and
 * How Lyra works with feedback on (account-how-it-works-v3.html, 1a). For a person to set beside the drawings. Nothing
 * here judges how a state looks. A test fails only when the state does not come. The folder:
 *   signed-in-pictures/states-friends-meet/<state>-<width>-<theme>.png   the whole length of the page
 *
 * The browser's clock stands on the fixed day of updates-day.cjs, or on the Sunday before it. Every price, close and split is made up and answered
 * in the browser, so nothing here depends on a live price. A holding typed here is saved only as far as the page can
 * tell: other tests sign in as the same reader, who must still own nothing.
 */
const SIZES = [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']] as const;

const STARTING = reader('starting-reader@example.test');
const NO_HOLDINGS = reader('new-reader@example.test');
const HOLDER = reader('alerts-reader@example.test');

const COMPANIES: Record<string, string> = {
  NVDA: 'NVIDIA', MSFT: 'Microsoft', TXN: 'Texas Instruments', META: 'Meta Platforms', 'CBA.AX': 'Commonwealth Bank', 'BHP.AX': 'BHP Group', 'CSL.AX': 'CSL',
};
const australian = (symbol: string) => symbol.endsWith('.AX');

/** A share's made-up year to the fixed day's last close, the same one Updates is pictured with. */
function yearOf(symbol: string) {
  const [{ timestamp, indicators }] = day.chartFor(symbol).chart.result as [{ timestamp: number[]; indicators: { quote: [{ close: number[] }] } }];
  return { dates: timestamp.map((seconds) => new Date(seconds * 1000).toISOString().slice(0, 10)), closes: indicators.quote[0].close, lastDayFinished: true };
}
/** Bought on one of those days, at that day's close. */
function bought(symbol: string, quantity: number, sessionsAgo: number) {
  const { dates, closes } = yearOf(symbol);
  const at = dates.length - sessionsAgo;
  return { symbol, quantity, averageBuyPrice: closes[at], purchaseDate: dates[at] };
}
/** What a look-up answers: the last close of that year, and its move from the one before. */
function priceOf(symbol: string) {
  const { dates, closes } = yearOf(symbol);
  const [before, price] = closes.slice(-2);
  return {
    valid: true, symbol, name: COMPANIES[symbol] ?? null, price, currency: australian(symbol) ? 'AUD' : 'USD', exchange: australian(symbol) ? 'ASX' : 'NasdaqGS',
    changePercent: (price / before - 1) * 100, asOf: `${dates[dates.length - 1]}T${australian(symbol) ? '05:10' : '21:00'}:00Z`,
  };
}
const noPriceFor = (symbol: string) => ({ valid: false, symbol, name: null, price: null, currency: null, exchange: null, changePercent: null, error: 'No price came back.' });

const asked = (route: Route) => route.request().postDataJSON() as { symbol: string; symbols: string[]; holdings: { symbol: string }[] };
/** Every read and save the joining screens make about a holding. */
async function answers(page: Page, { missing }: { missing?: string } = {}) {
  await page.route('**/api/ticker-lookup', (route) => {
    const { symbol } = asked(route);
    return route.fulfill({ json: symbol === missing ? noPriceFor(symbol) : priceOf(symbol) });
  });
  await page.route('**/api/holdings/actions', (route) =>
    route.fulfill({ json: { actions: Object.fromEntries(asked(route).symbols.map((symbol) => [symbol, { splits: [], closes: {}, dividends: [], currency: australian(symbol) ? 'AUD' : 'USD', readAt: day.STARTS_AT }])) } }));
  await page.route('**/api/holdings/closes', (route) =>
    route.fulfill({ json: { closes: Object.fromEntries(asked(route).symbols.map((symbol) => [symbol, yearOf(symbol)])) } }));
  await page.route('**/api/portfolio/frame', (route) => {
    const index = yearOf('^GSPC');
    return route.fulfill({ json: { audPerUsd: 1.5, rateSession: index.dates[index.dates.length - 1], rates: null, indices: { USD: index, AUD: null } } });
  });
  await page.route('**/api/portfolio', (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ json: { ok: true, added: asked(route).holdings.map(({ symbol }) => symbol) } }) : route.fallback());
}
/** Holdings kept on this device from a look around, which setup opens on. */
const lookedAround = (page: Page, holdings: ReturnType<typeof bought>[]) =>
  page.addInitScript((book) => window.localStorage.setItem('lyra.portfolio.holdings', book), JSON.stringify(holdings));

type State = {
  name: string;
  path: string;
  /** Left out for a visitor. */
  user?: SampleUser;
  before?: (page: Page) => Promise<unknown>;
  /** The steps to the state, ending on something only that state shows. */
  open: (page: Page) => Promise<void>;
};

const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
const step = (page: Page, says: string) => expect(page.getByRole('progressbar', { name: 'Setup' })).toHaveAttribute('aria-valuetext', says);
const press = async (page: Page, name: string) => {
  const button = page.getByRole('button', { name, exact: true });
  await started(button);
  await button.click();
};

const typeOne = async (page: Page) => {
  await press(page, 'Type a holding');
  await title(page, 'Type a holding');
  await page.getByLabel('Ticker or company name').fill('NVDA');
  await press(page, 'Add');
  await page.getByLabel('Shares of NVDA').fill('10');
  await page.getByLabel('Average price paid for NVDA').fill('120');
  // Its price is there, with the day's move.
  await expect(page.getByRole('listitem').filter({ hasText: 'NVIDIA' })).toContainText('%');
};
/** The holdings are said to be theirs, and the goal is left for later. */
const toTheLastScreen = async (page: Page, theirs: string) => {
  await press(page, theirs);
  await step(page, '4 of 5');
  await press(page, 'Skip');
  await step(page, '5 of 5');
};

const TRADES = ['Date,Reference,Type,Code,Quantity,Unit Price,Brokerage', '03/02/2026,N1,B,CBA,10,100,10', '04/02/2026,N2,B,BHP,20,40,10'];
/** Not a table at all, so it is not one to name the columns of. */
const A_LETTER = ['Your December statement is ready.', 'Open it in the app.'];
const choose = async (page: Page, lines: string[]) => {
  await started(page.getByRole('button', { name: 'Load your CommSec file', exact: true }));
  await page.getByLabel('Your CommSec file').setInputFiles({ name: 'december.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
};

const JOINING: State[] = [
  {
    name: 'join-2-check-your-email', path: '/auth/signup',
    open: async (page) => {
      const create = page.getByRole('button', { name: 'Create account', exact: true });
      await started(create);
      const typed = { firstName: 'Sam', lastName: 'Sample', email: 'sam@example.test', pin: '246810' };
      for (const [box, text] of Object.entries(typed)) await page.locator(`input[name="${box}"]`).fill(text);
      await create.click();
      await title(page, 'Check your email');
      await expect(page.getByText('Tap the link we sent')).toBeVisible();
    },
  },
  { name: 'join-3c-one-typed', path: '/onboarding', user: STARTING, before: answers, open: typeOne },
  {
    // The file is looked up for splits before it is shown. That answer never comes, so the picture is of the wait.
    name: 'join-3d-file-being-read', path: '/onboarding', user: STARTING,
    before: (page) => page.route('**/api/holdings/actions', () => undefined),
    open: async (page) => { await choose(page, TRADES); await title(page, 'Reading your file'); },
  },
  {
    name: 'join-3e-file-not-read', path: '/onboarding', user: STARTING,
    open: async (page) => {
      await choose(page, A_LETTER);
      await expect(page.getByText('That file could not be read')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try another file' })).toBeVisible();
    },
  },
  {
    name: 'join-5b-no-day-bought', path: '/onboarding', user: STARTING, before: answers,
    open: async (page) => {
      await typeOne(page);
      await toTheLastScreen(page, 'This is mine');
      await title(page, 'Your first holding is in');
      await expect(page.getByRole('button', { name: /^Add the day you bought/ })).toBeVisible();
    },
  },
  {
    name: 'join-5c-price-missing', path: '/onboarding', user: STARTING,
    before: async (page) => {
      await answers(page, { missing: 'TXN' });
      await lookedAround(page, [bought('MSFT', 12, 200), bought('NVDA', 40, 160), bought('TXN', 15, 120), bought('META', 6, 80)]);
    },
    open: async (page) => {
      await title(page, '4 holdings found');
      await toTheLastScreen(page, 'These are mine');
      await title(page, 'Your 4 holdings are in');
      await expect(page.getByText('No price for TXN yet')).toBeVisible();
    },
  },
  {
    name: 'join-5e-only-australian', path: '/onboarding', user: STARTING,
    before: async (page) => {
      await answers(page);
      await lookedAround(page, [bought('CBA.AX', 10, 200), bought('BHP.AX', 30, 140), bought('CSL.AX', 5, 90)]);
    },
    open: async (page) => {
      await title(page, '3 holdings found');
      await toTheLastScreen(page, 'These are mine');
      await title(page, 'Your 3 holdings are in');
      await expect(page.getByRole('img', { name: /^Each holding since you bought it: / })).toBeVisible();
    },
  },
  {
    name: '84-import-from-a-broker', path: '/portfolio#import', user: NO_HOLDINGS,
    open: (page) => expect(page.getByText('Choose a file or drop it here')).toBeVisible(),
  },
];

/** Taken from the copy of the app that runs on a Sunday, with feedback on. */
const ON_A_SUNDAY: State[] = [
  {
    name: '91-updates-no-session-today', path: '/updates', user: HOLDER,
    open: async (page) => {
      await expect(page.getByText('No US session today.').first()).toBeVisible();
      await expect(page.getByText("These are Friday's figures.").first()).toBeVisible();
      // Every part that loads behind the page has arrived: no outline is left.
      await expect(page.locator('[data-one-read] [data-outline]')).toHaveCount(0, { timeout: 20_000 });
    },
  },
  {
    name: '75-how-it-works-feedback-on', path: '/account/how-it-works', user: HOLDER,
    open: (page) => expect(page.getByText('How feedback works', { exact: true }).first()).toBeVisible(),
  },
];

for (const state of [...JOINING, ...ON_A_SUNDAY]) {
  const sunday = ON_A_SUNDAY.includes(state);
  for (const [width, theme] of SIZES) {
    test(`states friends meet: ${state.name} at ${width} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
      await page.clock.setFixedTime(new Date(sunday ? day.WEEKEND_STARTS_AT : day.STARTS_AT));
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('lyra-theme', chosen);
        window.localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      if (state.user) await signIn(page, state.user);
      await state.before?.(page);

      const response = await page.goto(`${sunday ? WEEKEND : ''}${state.path}`);
      expect(response?.status(), `${state.path} answered with an error`).toBeLessThan(400);
      expect(new URL(page.url()).pathname, `${state.path} sent the reader somewhere else`).toBe(state.path.split('#')[0]);
      await state.open(page);
      await expectNoCrash(page);
      const length = await page.evaluate(() => document.documentElement.scrollHeight);
      if (length > page.viewportSize()!.height) await page.setViewportSize({ width, height: length });
      await page.screenshot({ path: `signed-in-pictures/states-friends-meet/${state.name}-${width}-${theme}.png`, fullPage: true });
    });
  }
}
