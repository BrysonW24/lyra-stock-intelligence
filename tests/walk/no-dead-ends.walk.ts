import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { appRoutes, DYNAMIC } from '../e2e/routes';
import { expect, started, stubTickerLookup, test } from '../e2e/support';
import { reader, signIn } from '../signed-in/session';
import { PAGES_AT_LEAST } from './rules';
import { settle, stopWrites, walkPage, type Walk } from './walker';

/**
 * Follows every link and presses every button, as a visitor who chose Look around and as a signed-in reader, at phone
 * and laptop widths. What it will not press, and why, is one list in rules.ts, and each match is printed in the report.
 *
 * ONE EXCEPTION, by ruling: 28 buttons on /visual-library, the team's page of sample parts, do nothing on purpose. They
 * are named one by one in rules.ts (SAMPLE_BUTTONS), pressed all the same, and listed in the report. A new one is a red.
 * Links there are followed, the page must open without errors, and the exception ends, as a red, the day any page of the
 * app leads there. It covers no other page.
 *
 * It runs against the build of the signed-in pictures: the unchanged app with a made-up database, so there is no real
 * account, no secret, nothing to send with and no paid AI. A red here is a fault on a screen. It goes to the lane that
 * owns the screen; it is not quietened here.
 */
const READERS = {
  'look around': (page: Page) => page.context().addCookies([{ name: 'lyra_demo', value: '1', domain: 'localhost', path: '/' }]),
  'signed in': (page: Page) => signIn(page, reader('alerts-reader@example.test')),
} as const;

const ROUTES = appRoutes().sort();
const slug = (text: string) => text.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';

async function ready(page: Page, as: keyof typeof READERS, writes: string[]) {
  await stopWrites(page, writes);
  await stubTickerLookup(page);
  // The first-visit tour would cover Home. It has its own tests.
  await page.addInitScript(() => window.localStorage.setItem('lyra.tourSeen', 'true'));
  await READERS[as](page);
}

for (const as of Object.keys(READERS) as (keyof typeof READERS)[]) {
  test(`${as}: no page has dropped out of the walk`, () => {
    expect(ROUTES.length, 'fewer pages than PAGES_AT_LEAST in rules.ts').toBeGreaterThanOrEqual(PAGES_AT_LEAST);
    // For report.mjs, which fails when a part reports fewer pages than the app has.
    mkdirSync('walk-report', { recursive: true });
    writeFileSync('walk-report/wanted.json', JSON.stringify({ pages: ROUTES.length }));
  });

  for (const route of ROUTES) {
    test(`${as}: ${route}`, async ({ page, problems, browser, baseURL }, info) => {
      const writes: string[] = [];
      await ready(page, as, writes);
      const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, timezoneId, locale } = info.project.use;
      const walk: Walk = {
        as, width: info.project.name, origin: baseURL!, routes: ROUTES, problems, writes, browser, finger: hasTouch,
        freshPage: async () => {
          const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, timezoneId, locale, serviceWorkers: 'block' });
          const fresh = await context.newPage();
          fresh.on('close', () => void context.close());
          await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (blocked) => blocked.fulfill({ status: 200, body: '' }));
          await ready(fresh, as, []);
          return fresh;
        },
      };
      const report = await walkPage(page, DYNAMIC[route] ?? route, walk);
      mkdirSync('walk-report/pages', { recursive: true });
      writeFileSync(`walk-report/pages/${slug(as)}--${info.project.name}--${slug(route)}.json`, JSON.stringify(report, null, 1));
      expect(report.faults.map((one) => `${one.what}: ${one.detail}   [${one.path.join(' > ')}]${one.waiting ? `   (${one.waiting})` : ''}`)).toEqual([]);
    });
  }
}

// A separate visit at the exact breakpoint. Keep the ordinary walks above at every project's own size.
test.describe('the open column at the laptop boundary', () => {
  test.use({ viewport: { width: 1280, height: 640 }, isMobile: false, hasTouch: false });

  test('signed in: opening a Wire signal keeps Back reachable at 1280', async ({ page }) => {
    await ready(page, 'signed in', []);
    await page.goto('/wire');
    const signal = page.getByRole('region', { name: 'Feed' }).getByRole('button', { name: /NVDA.*Signal/i }).first();
    await started(signal);
    await signal.click();
    const column = page.getByRole('region', { name: 'NVDA opened' });
    await expect(column).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await column.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(column).toHaveCount(0);
    await expect(signal).toBeVisible();
  });

  test('look around: both sample figures fit without a temporary Pause control', async ({ page }) => {
    await ready(page, 'look around', []);
    await page.goto('/visual-library');
    const tape = page.locator('[data-tape="Two"]');
    await started(tape);
    await expect(tape.getByRole('link')).toHaveCount(2);
    await expect(tape.getByRole('button', { name: 'Pause the Two tape' })).toHaveCount(0);
    await expect(tape.locator('.tape-run')).toHaveCount(0);
  });

  for (const as of Object.keys(READERS) as (keyof typeof READERS)[]) {
    test(`${as}: evidence and holdings stay open as the page scrolls`, async ({ page }) => {
      await ready(page, as, []);
      await page.goto('/findings');
      const voice = page.getByRole('button', { name: /XVOX1/ });
      await started(voice);
      await voice.click();
      const finding = page.getByRole('region', { name: 'Investigation detail' });
      const evidence = finding.getByRole('button', { name: /Volume 2[.]3x/ });
      await evidence.click();
      await expect(finding.getByText('What it does not prove', { exact: true })).toBeVisible();
      await finding.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(evidence).toBeVisible();
      await finding.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(finding).toHaveCount(0);

      await page.goto('/investors');
      const manager = page.getByRole('region', { name: 'Managers' }).getByRole('button', { name: /Coatue Management/ });
      await started(manager);
      await manager.click();
      const column = page.getByRole('region', { name: 'Coatue Management opened' });
      const holdings = column.getByRole('radio', { name: 'Top holdings' });
      await holdings.click();
      await settle(page);
      await expect(holdings).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.setViewportSize({ width: 1279, height: 640 });
      await expect(page.getByRole('dialog').getByRole('radio', { name: 'Top holdings' })).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 640 });
      await column.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(column).toHaveCount(0);
      await expect(manager).toBeFocused();
    });
  }
});

test('signed in: the phone opens each requested holding and returns to the list', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await ready(page, 'signed in', []);
  await page.goto('/portfolio');
  await settle(page);
  const list = page.locator('[data-holdings-list] [data-view="list"]');
  for (const symbol of ['NVDA', 'MSFT']) {
    const opener = list.getByRole('button', { name: symbol + ' details', exact: true });
    await expect(opener).toHaveAttribute('data-open-holding', /.+/);
    await opener.click();
    const holding = page.locator('[data-holding-page="' + symbol + '"]');
    await expect(holding).toBeVisible();
    await holding.getByRole('button', { name: 'Back to Portfolio' }).click();
    await expect(holding).toHaveCount(0);
    await expect(opener).toBeVisible();
  }
});
