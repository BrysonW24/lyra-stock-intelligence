import type { Page } from '@playwright/test';
import { UPDATES } from '../../playwright.signed-in.config';
import { answerMade } from '../../src/lib/ai/answer-made';
import type { IdeaAnswer } from '../../src/lib/ai/idea-question';
import { NO_ORDER_PLACED } from '../../src/lib/ai/order-claims';
import { expect, expectNoCrash, started, test } from '../e2e/support';
import { reader, signIn, type SampleUser } from './session';
// @ts-expect-error a plain Node file, loaded as it is before the app's server starts
import day from './updates-day.cjs';

/**
 * What a friend meets while using Ask, a practice trade, the Watchlist, Radar, a stock page and their alerts, and
 * nothing else pictures. For a person to set beside the drawings: ask-idea-proof-b-v3.html (2, 5, 6, 12, 13 and 14),
 * practice-stop-b-v3.html (4 and 8) and rows 87, 88, 90, 92 and 99. What a friend meets on the way in is in
 * states-friends-meet.shots.ts. Nothing here judges how a state looks: a test fails only when the state does not come.
 *   signed-in-pictures/states-friends-use/<state>-<width>-<theme>.png        the window, as a person sees it
 *   signed-in-pictures/states-friends-use/<state>-<width>-<theme>-full.png   the whole page, when it is longer
 *
 * No model answers a picture run and nothing is bought or saved: each answer is made up here, in the server's own words.
 */
const SIZES = [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']] as const;

const HOLDER = reader('alerts-reader@example.test');
const TRYING = reader('trying-reader@example.test');
/** The one reader who is shown a whole made-up scan. */
const WHOLE_SCAN = reader('charts-reader@example.test');

type State = {
  name: string;
  path: string;
  user: SampleUser;
  /** Taken from the copy of the app that has made-up prices for every share, on its own fixed day. */
  madeUpPrices?: true;
  before?: (page: Page) => Promise<unknown>;
  open: (page: Page) => Promise<unknown>;
};

/* Ask */
const ASK = '**/api/ai/chat';
const whoAnswers = (page: Page) =>
  page.route('**/api/ai/status', (route) => route.fulfill({ json: { hostedOpenAi: false, hostedOpenAiModel: '', sharedGoogle: false, freeAvailable: true, authenticated: true } }));
const answers = (json: object) => async (page: Page) => {
  await whoAnswers(page);
  await page.route(ASK, (route) => route.fulfill({ json: { ok: true, suggestions: [], ...json } }));
};

/** Ask opened and the question sent. A phone's bar opens Ask as a page; a wide screen's opens it as a panel beside the page. */
async function ask(page: Page, question: string) {
  const button = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
  await started(button);
  await button.click();
  const sheet = page.viewportSize()!.width < 1024 ? page.getByRole('main') : page.getByRole('dialog', { name: 'Ask Lyra' });
  await sheet.getByLabel('Message to Lyra').fill(question);
  await sheet.getByLabel('Message to Lyra').press('Enter');
  return sheet;
}

const SCAN = "Lyra's scan, Wed 23 Dec";
const FALL = { fact: 'Its biggest fall in the past year was 23%, July to October', source: 'US$196.40 on 14 July to US$151.20 on 9 Oct (Yahoo)' };
const COUNT = {
  label: 'How often strong setups rose',
  lines: [{ fact: '61 of 119 strong setups rose above costs in 20 trading days', source: 'Track Record, every past strong setup to Tue 24 Nov. Past results do not predict the next one' }],
};
/** NVDA's evidence, then the steps under it, as `buyReply` sends them (src/lib/ai/idea-answer.ts). */
const evidence = (groups: IdeaAnswer['groups']) => ({
  idea: {
    symbol: 'NVDA', company: 'NVIDIA', price: 'US$182.40', move: { text: '+1.8% Wed', tone: 'up' }, groups,
    note: ['Price from Yahoo Finance, Wed 23 Dec.', 'Not checked: news.'],
  } satisfies IdeaAnswer,
  tryStep: { symbol: 'NVDA', label: 'Try it with pretend money' },
  logStep: { symbol: 'NVDA', company: 'NVIDIA', score: 80 },
  goStep: { label: 'Open NVDA', href: '/tickers/NVDA' },
});

const ASK_STATES: State[] = [
  {
    name: 'ask-2-asked-to-buy', path: '/', user: HOLDER,
    before: answers({
      text: `${NO_ORDER_PLACED} Here is what is on record.`,
      ...evidence([
        { label: 'Against', lines: [FALL] },
        { label: 'For', lines: [{ fact: "A strong setup on Lyra's scan", source: SCAN }, { fact: 'Volume 2.1 times its 20-day average', source: SCAN }] },
        COUNT,
      ]),
    }),
    open: async (page) => {
      const sheet = await ask(page, 'Buy 5 NVDA for me');
      await expect(sheet.getByText(NO_ORDER_PLACED).first()).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'Try it with pretend money' })).toBeVisible();
    },
  },
  {
    name: 'ask-5-not-scanned', path: '/', user: HOLDER,
    before: answers({
      text: 'Lyra does not say what to buy or sell. Lyra has not scanned SNAP, so there is no evidence for or against it here.',
      logStep: { symbol: 'SNAP', company: 'Snap', score: null },
    }),
    open: async (page) => {
      const sheet = await ask(page, 'Should I buy SNAP?');
      await expect(sheet.getByText(/Lyra has not scanned SNAP/).first()).toBeVisible();
    },
  },
  {
    name: 'ask-6-not-a-strong-setup', path: '/', user: HOLDER,
    before: answers({
      text: 'Lyra does not say what to buy or sell. Here is what is on record.',
      ...evidence([
        { label: 'Against', lines: [{ fact: "Not a strong setup on Lyra's scan", source: SCAN }, { fact: '4% below its 50-day average', source: SCAN }, FALL] },
        COUNT,
      ]),
      logStep: { symbol: 'NVDA', company: 'NVIDIA', score: 58 },
    }),
    open: async (page) => {
      const sheet = await ask(page, 'Should I buy NVDA?');
      await expect(sheet.getByText("Not a strong setup on Lyra's scan").first()).toBeVisible();
    },
  },
  {
    name: 'ask-12-nothing-new-some-held', path: '/', user: HOLDER,
    before: answers({
      text: ['Nothing new worth a look today.', 'Lyra checked 99 companies, on prices from Wed 23 Dec.', 'What you already hold or watch is left out.'].join('\n'),
      link: { label: 'Open radar', href: '/radar' },
    }),
    open: async (page) => {
      const sheet = await ask(page, 'What is new on the radar today?');
      await expect(sheet.getByText('What you already hold or watch is left out.').first()).toBeVisible();
      await expect(sheet.getByRole('link', { name: 'Open radar' })).toBeVisible();
    },
  },
  {
    name: 'ask-13-reading', path: '/', user: HOLDER,
    before: async (page) => {
      await whoAnswers(page);
      // Never answered: the picture is of the wait.
      await page.route(ASK, () => undefined);
    },
    open: async (page) => {
      const sheet = await ask(page, 'What is new on the radar today?');
      await expect(sheet.getByRole('status').filter({ hasText: "Reading Lyra's last scan" })).toBeVisible();
    },
  },
  {
    name: 'ask-14-no-answer', path: '/', user: HOLDER,
    before: async (page) => {
      await whoAnswers(page);
      await page.route(ASK, () => undefined);
      // Ask gives up after 65 seconds. Only that wait is cut short here; every other one is left as it is.
      await page.addInitScript(() => {
        const wait = AbortSignal.timeout.bind(AbortSignal);
        AbortSignal.timeout = (ms) => wait(ms > 60_000 ? 500 : ms);
      });
    },
    open: async (page) => {
      const sheet = await ask(page, 'What is new on the radar today?');
      await expect(sheet.getByText('Lyra could not answer just now.').first()).toBeVisible();
      await expect(sheet.getByText('The answer took too long to arrive.').first()).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'Try again' })).toBeVisible();
    },
  },
  {
    name: '87-how-the-answer-was-made', path: '/', user: HOLDER,
    before: answers({
      text: "NVDA is a strong setup on Lyra's last scan.\nIts volume was 2.1 times its 20-day average.",
      // Worked out by the app's own code, so the fold can never say words the server does not.
      made: answerMade({
        scanned: 99, scanAge: '3 hours ago', book: { where: 'account', given: ['holdings', 'watchlist', 'goal'], unread: [], withheld: false },
        research: ['NVDA'], researchFailed: [], trades: 'read', alerts: 'read', recalled: false, limits: true, market: true, guides: false,
        funds: 'not-connected', listings: 'none', calendar: 'read', rows: 0,
      }),
    }),
    open: async (page) => {
      const sheet = await ask(page, 'Why is NVDA a strong setup?');
      const fold = sheet.getByText('How this answer was made', { exact: true });
      await fold.click();
      await expect(sheet.getByText('Code filled the figures', { exact: true })).toBeVisible();
      await expect(sheet.getByRole('list', { name: 'Not checked' })).toBeVisible();
      await fold.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    },
  },
];

/* The first practice trade */
const ORDER = '**/api/trading/paper-bot';
/** An order the server has checked and the reader has not approved. */
const PROPOSED = {
  ok: true, status: 'proposed', token: 'sample', requiresApproval: true,
  verdict: {
    readiness: 'paper_trade_eligible', confidence: 0.62,
    reasons: ["It is a strong setup on Lyra's scan.", 'Its volume was 2.1 times its 20-day average.'],
    missingEvidence: ['Company news since the scan.'],
    citations: ["Lyra's scan, Wed 23 Dec"],
  },
  intent: { id: 'sample', symbol: 'NVDA', side: 'buy', quantity: 10, notionalValue: 1000, status: 'pending_approval' },
  report: { passed: true, requiresApproval: true, blocking: [], warnings: [] },
  costs: { simulatedFee: 3, currencyCost: 5, currency: 'USD' },
  each: { price: 100, currency: 'USD' },
  price: { sessions: [{ market: 'US', open: false, day: '2026-12-24' }] },
  evidence: {
    reasons: [{ fact: 'Volume 2.1 times its 20-day average', from: SCAN }],
    count: { fact: '61 of 119 strong setups rose above costs in 20 trading days', from: 'Track Record, every past strong setup to Tue 24 Nov' },
    risk: { fact: 'Its biggest fall in the past year was 23%, July to October.', from: 'US$96.40 on 14 July to US$74.20 on 9 Oct (Yahoo).' },
  },
  ifWrong: { stopPrice: 90, perShare: 10, loss: 100, currency: 'USD' },
  accountShare: { percent: 6.3, limit: 15 },
};
async function review(page: Page) {
  const button = page.getByRole('button', { name: 'Review practice trade' });
  await started(button);
  await button.click();
}

const PRACTICE_STATES: State[] = [
  {
    name: 'practice-8-being-checked', path: '/paper-bot?symbol=NVDA', user: TRYING,
    // Never answered: the picture is of the wait.
    before: (page) => page.route(ORDER, () => undefined),
    open: async (page) => {
      await review(page);
      const checking = page.getByRole('button', { name: 'Checking…' });
      await expect(checking).toBeVisible();
      await checking.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    },
  },
  {
    name: 'practice-4-reasons-opened', path: '/paper-bot?symbol=NVDA', user: TRYING,
    before: (page) => page.route(ORDER, (route) => route.fulfill({ json: PROPOSED })),
    open: async (page) => {
      await review(page);
      await expect(page.getByRole('button', { name: 'Approve practice fill' })).toBeVisible();
      const read = page.getByRole('region', { name: 'Practice trade checks' }).locator('summary').filter({ hasText: /^Lyra.s read/ });
      await read.click();
      await expect(page.getByText('Confidence 62%')).toBeVisible();
      await expect(page.getByText('Company news since the scan.')).toBeVisible();
      await read.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    },
  },
];

/* Every week */
const EVERYDAY_STATES: State[] = [
  {
    // The stock page opens on the longest span its prices cover, 1Y here, so 1M is the one to press.
    name: '88-stock-chart-1m-pressed', path: '/tickers/NVDA', user: HOLDER, madeUpPrices: true,
    open: async (page) => {
      const card = page.getByRole('region', { name: 'How it is doing', exact: true }).filter({ visible: true }).first();
      await expect(card.getByRole('radio', { name: '1Y' })).toBeVisible({ timeout: 45_000 });
      const month = card.getByRole('radio', { name: '1M' });
      await started(month);
      await month.click();
      await expect(month).toHaveAttribute('aria-checked', 'true');
      await expect(card.getByText('Past month')).toBeVisible();
      await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    },
  },
  {
    // A new account is set up on Fewer (75). The sample reader has no number saved, so theirs is given that one.
    name: '90-fewer-alerts-picked', path: '/account/notifications', user: HOLDER,
    before: (page) =>
      page.route('**/api/notifications', async (route) => {
        if (route.request().method() !== 'GET') return route.abort();
        const response = await route.fetch();
        const answer = (await response.json()) as { preferences: object };
        return route.fulfill({ response, json: { ...answer, preferences: { ...answer.preferences, minRelevanceScore: 75 } } });
      }),
    open: async (page) => {
      await page.getByRole('button', { name: /^How many/ }).click();
      await expect(page.getByRole('dialog', { name: 'How many' }).getByRole('radio', { name: 'Fewer' })).toBeChecked();
    },
  },
  {
    name: '92-watchlist-add-opened', path: '/watchlist', user: HOLDER,
    open: async (page) => {
      const add = page.getByRole('link', { name: 'Add a name', exact: true });
      await started(add);
      await add.click();
      const form = page.locator('#watch-rule');
      const ticker = form.locator('input[name="symbol"]');
      // The box is ready to type in without a second press.
      await expect(ticker).toBeFocused();
      await ticker.pressSequentially('AMD');
      await expect(form.getByRole('button', { name: /AMD/ }).first()).toBeVisible();
    },
  },
  {
    name: '99-radar-name-opened', path: '/radar', user: WHOLE_SCAN,
    open: async (page) => {
      const row = page.getByRole('main').getByRole('listitem').getByRole('button', { name: /^\S+ details$/ }).first();
      await started(row);
      await row.click();
      await expect(page.getByRole('group', { name: /^Why \S+ (scored|has)/ })).toBeVisible();
    },
  },
];

for (const state of [...ASK_STATES, ...PRACTICE_STATES, ...EVERYDAY_STATES]) {
  for (const [width, theme] of SIZES) {
    test(`states friends use: ${state.name} at ${width} in ${theme}`, async ({ page }) => {
      const height = width < 700 ? 812 : 900;
      await page.setViewportSize({ width, height });
      if (state.madeUpPrices) await page.clock.setFixedTime(new Date(day.STARTS_AT));
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('lyra-theme', chosen);
        window.localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      await signIn(page, state.user);
      await state.before?.(page);

      const response = await page.goto(`${state.madeUpPrices ? UPDATES : ''}${state.path}`);
      expect(response?.status(), `${state.path} answered with an error`).toBeLessThan(400);
      expect(new URL(page.url()).pathname, `${state.path} sent the signed-in reader somewhere else`).toBe(state.path.split('?')[0]);
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await state.open(page);
      await expectNoCrash(page);

      const file = `signed-in-pictures/states-friends-use/${state.name}-${width}-${theme}`;
      await page.screenshot({ path: `${file}.png` });
      const length = await page.evaluate(() => document.documentElement.scrollHeight);
      if (length <= height) return;
      await page.setViewportSize({ width, height: length });
      await page.screenshot({ path: `${file}-full.png`, fullPage: true });
    });
  }
}
