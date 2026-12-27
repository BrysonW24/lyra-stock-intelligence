import type { Page, Route } from '@playwright/test';
import { expect, expectNoCrash, started, test } from '../e2e/support';
// @ts-expect-error a plain Node file, shared with the stand-in
import { heldUsers } from './held-reads.mjs';
import { reader, signIn, type SampleUser } from './session';

/**
 * Appearance, Scan list, Strategy rules, Advanced, Your feedback, Updates and Practice while they wait for a read,
 * when a read failed, and with each sheet or choice one tap down: the drawn states nothing else pictures. For a person
 * to set beside the drawings, on made-up rows, as pictures.shots.ts is. Nothing here judges how a state looks. A
 * test fails only when the state does not come. The folder:
 *   signed-in-pictures/waits-and-failures/<state>-<width>-<theme>.png   the whole page, or a sheet over its window
 *
 * The number a name starts with is its row in shared-notes/states-saved-for-42-screens-2026-12-27.md. Updates on its
 * own fixed day (its outlines, and its failed read) is in updates-one-read.shots.ts, which has the store it needs.
 */
const SIZES = [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']] as const;

const held = (email: string) => (heldUsers() as SampleUser[]).find((user) => user.email === email)!;
/** The page waits for the last scan, and for nothing the browser can hold back. */
const SCAN_WAITS = held('scan-waits-reader@example.test');
const SCAN_LOST = held('scan-lost-reader@example.test');
const PAST_WAITS = held('past-waits-reader@example.test');
const PAST_LOST = held('past-lost-reader@example.test');
const ALERTS = reader('alerts-reader@example.test');
/** The reader with a whole made-up scan. */
const WHOLE_SCAN = reader('charts-reader@example.test');

type State = {
  name: string;
  path: string;
  /** Left out for a visitor. */
  user?: SampleUser;
  /** How far the page gets before it is looked at. One that waits for its own reads never gets to the end. */
  until?: 'its first words' | 'its reads are asked for';
  before?: (page: Page) => Promise<unknown>;
  /** The steps to the state, ending on something only that state shows. */
  open: (page: Page) => Promise<void>;
};

const loading = (page: Page, words: string) => expect(page.getByRole('status').filter({ hasText: words })).toBeVisible();
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
const press = async (page: Page, name: string | RegExp) => {
  const button = page.getByRole('button', { name }).filter({ visible: true }).first();
  await started(button);
  await button.click();
};

const APPEARANCE: State[] = [
  // Held by the frame round every Account page, so what shows is the app's plain loading page.
  { name: '71-appearance-loading', path: '/account/appearance', user: SCAN_WAITS, until: 'its first words', open: (page) => loading(page, 'Loading the page') },
  {
    name: '71-appearance-short-menu', path: '/account/appearance', user: ALERTS,
    open: async (page) => {
      const box = page.getByRole('checkbox', { name: /^Short menu/ });
      await started(box);
      // The box itself is drawn by the row, so the row's words take the tap, as a finger would.
      await page.getByText('Short menu', { exact: true }).click();
      await expect(box).toBeChecked();
      // It cannot be pressed again until the page has come back with the shorter bar.
      await expect(box).toBeEnabled();
    },
  },
  {
    name: '71-appearance-full', path: '/account/appearance', user: ALERTS,
    open: async (page) => {
      const full = page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: 'Full', exact: true });
      await started(full);
      await full.click();
      await expect(full).toHaveAttribute('aria-pressed', 'true');
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
    },
  },
];

const showAll = async (page: Page) => {
  await press(page, /^Show all \d+/);
  await expect(page.getByRole('button', { name: 'Sort: default' })).toBeVisible();
};
/** Its loading page, a search with no match and a list that could not be read are pictured with rows 61 to 70 (account-scan-list-*). */
const SCAN_LIST: State[] = [
  { name: '72-scan-list-all', path: '/settings', user: WHOLE_SCAN, open: showAll },
  {
    name: '72-scan-list-sort', path: '/settings', user: WHOLE_SCAN,
    open: async (page) => {
      await showAll(page);
      await press(page, 'Sort: default');
      await expect(page.getByRole('dialog', { name: 'Sort' }).getByRole('button', { name: 'Default order' })).toBeVisible();
    },
  },
];

const RULES: State[] = [
  { name: '73-strategy-rules-loading', path: '/settings/rules', user: SCAN_WAITS, until: 'its first words', open: (page) => loading(page, 'Loading the page') },
  {
    name: '73-strategy-rules-not-read', path: '/settings/rules', user: SCAN_LOST,
    open: async (page) => {
      await expect(page.getByText('The last scan could not be read')).toBeVisible();
      await expect(page.getByText('Not known', { exact: true })).toBeVisible();
    },
  },
];

const lockSheet = (page: Page) => page.getByRole('dialog', { name: 'Device lock' });
const openLock = async (page: Page) => {
  await press(page, /^Device lock/);
  await expect(lockSheet(page)).toBeVisible();
};
/** Made-up digits, kept nowhere but this test's own browser. */
const typePins = async (page: Page, first: string, second: string) => {
  await openLock(page);
  await lockSheet(page).getByLabel('Set PIN').fill(first);
  await lockSheet(page).getByLabel('Confirm PIN').fill(second);
};
const turnOn = async (page: Page) => {
  await typePins(page, '2580', '2580');
  await lockSheet(page).getByRole('button', { name: 'Turn on lock' }).click();
  await expect(page.getByText('Lock is on', { exact: true })).toBeVisible();
};
/** What a press on a link asks the server for. What the app loads ahead of a press is left alone: the outline comes with it. */
const pressed = (route: Route) => !route.request().headers()['next-router-prefetch'];
const ADVANCED: State[] = [
  {
    // Opened from Account, whose frame is already there. Opened by its address, it shows what 71-appearance-loading does.
    name: '74-advanced-loading', path: '/account', user: ALERTS,
    before: (page) =>
      page.route((url) => url.pathname === '/account/advanced' && url.searchParams.has('_rsc'), (route) => (pressed(route) ? undefined : route.continue())),
    open: async (page) => {
      const row = page.getByRole('link', { name: 'Advanced' });
      await row.scrollIntoViewIfNeeded();
      await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((asked) => new URL(asked.name).pathname === '/account/advanced')), { message: 'the outline was not loaded ahead' }).toBe(true);
      await row.click();
      await loading(page, 'Loading Advanced');
    },
  },
  { name: '74-advanced-device-lock', path: '/account/advanced', user: ALERTS, open: openLock },
  {
    name: '74-advanced-pins-differ', path: '/account/advanced', user: ALERTS,
    open: async (page) => {
      await typePins(page, '2580', '25801');
      await lockSheet(page).getByRole('button', { name: 'Turn on lock' }).click();
      await expect(lockSheet(page).getByText('PINs do not match.')).toBeVisible();
    },
  },
  { name: '74-advanced-lock-on', path: '/account/advanced', user: ALERTS, open: turnOn },
  {
    name: '74-advanced-lock-on-sheet', path: '/account/advanced', user: ALERTS,
    open: async (page) => {
      await turnOn(page);
      await openLock(page);
      await expect(lockSheet(page).getByRole('button', { name: 'Turn off lock' })).toBeVisible();
    },
  },
  {
    name: '74-advanced-pin-not-saved', path: '/account/advanced', user: ALERTS,
    open: async (page) => {
      await typePins(page, '2580', '2580');
      // A browser that will not store anything, from here on.
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('made-up failure', 'QuotaExceededError'); }; });
      await lockSheet(page).getByRole('button', { name: 'Turn on lock' }).click();
      await expect(lockSheet(page).getByText('Not saved', { exact: true })).toBeVisible();
      await expect(lockSheet(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    },
  },
];

const at = (day: number) => `${new Date().getFullYear()}-01-${String(day).padStart(2, '0')}T02:00:00Z`;
const url = (number: number) => `https://github.com/example/lyra/issues/${number}`;
const post = (number: number, title: string, day: number, kind: 'idea' | 'bug') => ({ number, title, kind, url: url(number), at: at(day) });
const SENT = {
  ok: true,
  raised: [post(1498, 'The Themes chart is cut off on my phone', 18, 'bug'), post(1470, 'Add a dark mode for the charts', 16, 'idea'), post(1455, 'The search box covers the menu', 14, 'bug')],
  states: { 1498: { state: 'open', at: at(18) }, 1470: { state: 'open', at: at(16) }, 1455: { state: 'closed', at: at(20) } },
  readAt: at(22),
};
const mine = (page: Page, answer: (route: Route) => Promise<void> | undefined) => page.route('**/api/feedback/mine**', answer);
/** Every feedback call is answered here, so nothing is ever posted anywhere. */
const feedbackAnswers = async (page: Page) => {
  await mine(page, (route) => route.fulfill({ json: SENT }));
  await page.route('**/api/feedback', (route) =>
    route.fulfill({ json: route.request().method() === 'POST' ? { ok: true, filed: true, issue: { number: 1512, url: url(1512), at: at(21) }, keep: null } : { publicRepo: 'example/lyra', privateContact: false } }));
};
const written = async (page: Page) => {
  await press(page, 'Send feedback');
  const sheet = page.getByRole('dialog', { name: 'Send feedback' });
  await sheet.getByLabel('What should change?').fill("Show the price before the market opens. At 8am it still says Friday's close.");
  await expect(sheet.getByText('What goes on GitHub')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Post it on GitHub' })).toBeEnabled();
  return sheet;
};
const FEEDBACK: State[] = [
  {
    name: '79-feedback-loading', path: '/feedback', until: 'its reads are asked for',
    before: (page) => mine(page, () => undefined),
    open: (page) => expect(page.getByRole('region', { name: 'Loading your feedback' })).toBeVisible(),
  },
  {
    name: '79-feedback-not-read', path: '/feedback',
    before: (page) => mine(page, (route) => route.fulfill({ status: 500, json: { ok: false } })),
    open: async (page) => {
      await expect(page.getByText('Your list could not be read.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    },
  },
  { name: '79-feedback-written', path: '/feedback', before: feedbackAnswers, open: async (page) => { await written(page); } },
  {
    name: '79-feedback-posted', path: '/feedback', before: feedbackAnswers,
    open: async (page) => {
      await (await written(page)).getByRole('button', { name: 'Post it on GitHub' }).click();
      await expect(page.getByRole('dialog', { name: 'Posted' }).getByText('#1512')).toBeVisible();
    },
  },
];

const UPDATES: State[] = [
  // The first thing a reader sees. The page's own outlines, once its read is in, are updates-one-read/loading.
  { name: '91-updates-loading', path: '/updates', user: SCAN_WAITS, until: 'its first words', open: (page) => loading(page, 'Loading the page') },
];

const PRACTICE: State[] = [
  {
    name: '98-practice-loading', path: '/education/practice', user: PAST_WAITS, until: 'its first words',
    open: async (page) => { await loading(page, 'Loading past charts'); await heading(page, 'Practice'); },
  },
  {
    name: '98-practice-not-read', path: '/education/practice', user: PAST_LOST,
    open: async (page) => {
      await expect(page.getByText('Past charts could not be read just now.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    },
  },
];

/** A sheet is pictured over the window it opens on, made taller when the sheet has more in it than the window shows. */
async function shoot(page: Page, file: string) {
  const { width, height } = page.viewportSize()!;
  const sheet = page.getByRole('dialog');
  const over = (await sheet.count()) > 0;
  // A sheet takes 85% of the window at most.
  const needs = over ? await sheet.first().evaluate((box) => (box.scrollHeight > box.clientHeight ? Math.ceil((box.scrollHeight + 4) / 0.85) : 0)) : await page.evaluate(() => document.documentElement.scrollHeight);
  if (needs > height) await page.setViewportSize({ width, height: needs });
  await page.screenshot({ path: `signed-in-pictures/waits-and-failures/${file}.png`, fullPage: !over });
}

for (const state of [...APPEARANCE, ...SCAN_LIST, ...RULES, ...ADVANCED, ...FEEDBACK, ...UPDATES, ...PRACTICE]) {
  for (const [width, theme] of SIZES) {
    test(`waits and failures: ${state.name} at ${width} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('lyra-theme', chosen);
        window.localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      if (state.user) await signIn(page, state.user);
      await state.before?.(page);

      const response = await page.goto(state.path, { waitUntil: state.until === 'its first words' ? 'commit' : 'load' });
      expect(response?.status(), `${state.path} answered with an error`).toBeLessThan(400);
      expect(new URL(page.url()).pathname, `${state.path} sent the reader somewhere else`).toBe(state.path);
      if (!state.until) await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
      await state.open(page);
      await expectNoCrash(page);
      await shoot(page, `${state.name}-${width}-${theme}`);
    });
  }
}
