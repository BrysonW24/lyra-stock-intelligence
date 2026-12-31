import type { Page } from '@playwright/test';
import { biggest, faults } from '../e2e/larger-text-faults';
import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, started, test } from '../e2e/support';
import { CHARTS } from '../../src/lib/world-today/registry';
import { reader, signIn } from './session';

/**
 * Twice the usual text on the pages only an account can open: World on a busy made-up day, Goal's form, limits and
 * message, and a company's stories in full. Then the way in, which only the build that knows about accounts draws. The visitor's pages are in tests/e2e/larger-text.e2e.ts. Pictures: signed-in-pictures/larger-text.
 */
test.use({ launchOptions: { args: ['--blink-settings=defaultFontSize=32'] } });

const WORLD = 'alerts-reader@example.test';
const GOAL = 'goal-behind-reader@example.test';
const NEWS = 'press-reader@example.test';
const TALK = 'charts-reader@example.test';
const LATE = CHARTS.find(({ kind, source }) => source === 'rba' && kind === 'yield')!.id;
const TURNED = CHARTS.find(({ short }) => short === 'Singapore')!.id;

/** A phone opens one market at a time; a laptop shows every tile. */
const openShares = async (page: Page) => {
  await expect(page.getByRole('radio', { name: 'Week' }).locator('visible=true').first()).toBeVisible();
  const shares = page.getByRole('button', { name: /^Shares/ });
  if (await shares.isVisible())
    await expect(async () => {
      if ((await shares.getAttribute('aria-expanded')) !== 'true') await shares.click();
      await expect(shares).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
    }).toPass();
  await expect(page.locator('[data-trend-tiles]').locator('visible=true').first()).toBeVisible();
};
const says = (words: string | RegExp) => async (page: Page) => void (await expect(page.getByText(words).locator('visible=true').first()).toBeVisible());

const SCREENS: { name: string; path: string; user: string; ready: (page: Page) => Promise<void> }[] = [
  { name: 'world', path: '/world', user: WORLD, ready: openShares },
  { name: 'world-changed', path: '/world/changed', user: WORLD, ready: says('Singapore') },
  { name: 'world-chart', path: `/world/${TURNED}`, user: WORLD, ready: says(/^Week: /) },
  { name: 'world-late-chart', path: `/world/${LATE}`, user: WORLD, ready: says('Waiting on the RBA') },
  { name: 'world-links', path: '/world/links', user: WORLD, ready: says('Thicker is stronger') },
  { name: 'world-then', path: '/world/then', user: WORLD, ready: async (page) => void (await expect(page.locator('[data-lines]').first()).toBeVisible()) },
  { name: 'world-route', path: '/world/then/oil_up', user: WORLD, ready: async (page) => void (await expect(page.locator('[data-steps]')).toBeVisible()) },
  { name: 'world-mood', path: '/world/mood', user: WORLD, ready: says('A mood gauge, not a signal to buy or sell.') },
  { name: 'goal-set', path: '/goal/set', user: GOAL, ready: async (page) => void (await expect(page.locator('[data-day-words]')).toBeVisible()) },
  { name: 'goal-limits', path: '/goal/limits', user: GOAL, ready: async () => {} },
  { name: 'goal-message', path: '/goal/message', user: GOAL, ready: async () => {} },
  { name: 'company-news', path: '/tickers/SWKS/news', user: NEWS, ready: says('Its usual, 3') },
  { name: 'company-coverage', path: '/tickers/AVGO/coverage', user: TALK, ready: async (page) => void (await expect(page.getByTestId('talk-others')).toBeVisible()) },
];

for (const width of [320, 375, 1280]) for (const { name, path, user, ready } of SCREENS) {
  test(`${name} holds twice the text at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
    await page.addInitScript(() => window.localStorage.setItem('lyra.tourSeen', 'true'));
    await signIn(page, reader(user));
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
    await expect(page.locator('[data-follows-text] h1').filter({ visible: true }).first()).toBeVisible();
    await ready(page);
    await expectNoCrash(page);
    await page.screenshot({ path: `signed-in-pictures/larger-text/${name}-${width}.png`, fullPage: true });
    expect(await biggest(page, 'h1')).toBe(30);
    expect(await faults(page)).toEqual([]);
  });
}

test("Home's Market mood row is as tall as its words", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.addInitScript(() => window.localStorage.setItem('lyra.tourSeen', 'true'));
  await signIn(page, reader(WORLD));
  await page.goto('/');
  const row = page.locator('[data-follows-text] [data-mood-row]').filter({ visible: true }).first();
  await expect(row).toContainText('close');
  await page.screenshot({ path: 'signed-in-pictures/larger-text/home-320.png', fullPage: true });
  expect(await row.evaluate((one) => [one.scrollWidth - one.clientWidth, one.scrollHeight - one.clientHeight].map((over) => over > 1))).toEqual([false, false]);
});

for (const width of [320, 375, 1280]) for (const [name, path] of [['sign-in', '/auth/login'], ['join', '/auth/signup'], ['forgot-pin', '/auth/forgot-pin']] as const) {
  test(`${name} holds twice the text at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
    await expect(page.locator('[data-follows-text] input[name="email"]')).toBeVisible();
    await expectNoCrash(page);
    await page.screenshot({ path: `signed-in-pictures/larger-text/${name}-${width}.png`, fullPage: true });
    expect(await biggest(page, 'label')).toBeGreaterThanOrEqual(28);
    expect(await faults(page)).toEqual([]);
  });
}

test('a slow sign-in has room for its words and its button on the shortest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  // The answer never comes, so the wait is there to look at.
  await page.route((url) => url.origin === STAND_IN && url.pathname === '/auth/v1/token', () => {});
  await page.goto('/auth/login');
  const send = page.getByRole('button', { name: 'Sign in', exact: true });
  await started(send);
  await page.locator('input[name="email"]').fill(reader(WORLD).email);
  await page.locator('input[name="pin"]').fill('246813');
  await send.click();
  const wait = page.getByTestId('sign-in-waiting');
  const again = wait.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await page.screenshot({ path: 'signed-in-pictures/larger-text/sign-in-slow-320.png', animations: 'disabled' });
  const [words, button] = [(await wait.getByRole('status').boundingBox())!, (await again.boundingBox())!];
  expect(words.y + words.height).toBeLessThanOrEqual(button.y);
  expect(button.y + button.height).toBeLessThanOrEqual(568);
});
