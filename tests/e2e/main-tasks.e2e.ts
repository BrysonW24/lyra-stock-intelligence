import type { Page } from '@playwright/test';
import { screenReaderFaults } from './named';
import { asReturningVisitor, expect, expectNoCrash, readLocal, started, stubTickerLookup, test } from './support';

/**
 * The main tasks in both themes, on three phones, a tablet, a laptop, and a laptop with everything at twice the size. journeys.e2e.ts
 * proves what each task does; this proves it can be done here, with nothing off the side and nothing a screen reader
 * could not name. The browser's 200% makes a 1280 window 640 wide with every pixel doubled, which is what the last look is.
 * A phone's own larger text setting is not covered.
 */
const LOOKS = [
  { look: 'a small phone, dark', width: 320, height: 568, scale: 2, theme: 'dark' },
  { look: 'a small phone, light', width: 320, height: 568, scale: 2, theme: 'light' },
  { look: 'a narrow phone, dark', width: 375, height: 812, scale: 3, theme: 'dark' },
  { look: 'a narrow phone, light', width: 375, height: 812, scale: 3, theme: 'light' },
  { look: 'a phone, dark', width: 390, height: 844, scale: 3, theme: 'dark' },
  { look: 'a phone, light', width: 390, height: 844, scale: 3, theme: 'light' },
  { look: 'a tablet, dark', width: 768, height: 1024, scale: 2, theme: 'dark' },
  { look: 'a tablet, light', width: 768, height: 1024, scale: 2, theme: 'light' },
  { look: 'a laptop, dark', width: 1280, height: 800, scale: 1, theme: 'dark' },
  { look: 'a laptop, light', width: 1280, height: 800, scale: 1, theme: 'light' },
  { look: 'a laptop at 200%, dark', width: 640, height: 450, scale: 2, theme: 'dark' },
  { look: 'a laptop at 200%, light', width: 640, height: 450, scale: 2, theme: 'light' },
] as const;

/** Nothing crashed, nothing runs off the side, and everything has a name. */
async function sound(page: Page, theme: string) {
  await expectNoCrash(page);
  // Light is marked on the page. Dark is the page with no mark (src/lib/theme.ts).
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme') ?? 'dark')).toBe(theme);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${page.url()} scrolls sideways`).toBeLessThanOrEqual(1);
  expect(await screenReaderFaults(page), page.url()).toEqual([]);
}

for (const { look, width, height, scale, theme } of LOOKS) {
  test.describe(look, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: scale });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((chosen) => {
        localStorage.setItem('lyra-theme', chosen);
        localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      await stubTickerLookup(page);
    });

    test('someone new reaches Home with a holding', async ({ page }) => {
      await page.goto('/welcome');
      await sound(page, theme);
      await page.getByRole('link', { name: 'Set up Lyra' }).first().click();
      const main = page.getByRole('main');
      await started(main.getByRole('button', { name: 'Type a holding', exact: true }));
      await main.getByRole('button', { name: 'Type a holding', exact: true }).click();
      await main.getByRole('textbox', { name: 'Ticker or company name' }).fill('NVDA');
      await main.getByRole('button', { name: 'Add', exact: true }).click();
      await main.getByRole('textbox', { name: 'Shares of NVDA' }).fill('10');
      await main.getByRole('textbox', { name: 'Average price paid for NVDA' }).fill('100');
      await sound(page, theme);
      await main.getByRole('button', { name: 'This is mine', exact: true }).click();
      await expect(main.getByRole('heading', { level: 1, name: /Your first holding is in/ })).toBeVisible();
      await sound(page, theme);
      await main.getByRole('button', { name: 'Open Home', exact: true }).click();
      await expect(page).toHaveURL(/localhost:\d+\/$/);
      await expect(page.locator('[data-home-widgets] [data-widget="book"]')).toBeVisible();
      await sound(page, theme);
    });

    test('someone set up can watch, hold, save, ask, and find feedback and Telegram', async ({ page }) => {
      test.setTimeout(150_000);
      await asReturningVisitor(page);

      await page.goto('/watchlist');
      await page.locator('#watch-rule').getByLabel('Ticker', { exact: true }).fill('AMD');
      await page.locator('#watch-rule').getByLabel(/^Price level/).fill('460');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.poll(() => readLocal(page, 'lyra.watchlist.items')).toEqual([expect.objectContaining({ symbol: 'AMD', targetBuyPrice: 460 })]);
      await sound(page, theme);

      await page.goto('/portfolio');
      await page.getByRole('button', { name: 'Add holding' }).click();
      await page.getByPlaceholder('Ticker', { exact: true }).fill('AMD');
      await page.getByPlaceholder('Quantity').fill('4');
      await page.getByPlaceholder('Average buy price').fill('200');
      await page.getByRole('button', { name: 'Add holding' }).click();
      await expect.poll(() => readLocal(page, 'lyra.portfolio.holdings')).toEqual([expect.objectContaining({ symbol: 'AMD', quantity: 4 })]);
      await sound(page, theme);

      await page.goto('/tickers/AMD');
      await sound(page, theme);
      await page.goto('/tickers/AMD/more');
      const save = page.getByRole('button', { name: 'Save for research' });
      await started(save);
      await save.click();
      await expect(save).toHaveAttribute('aria-pressed', 'true');
      await page.goto('/saved');
      await expect(page.getByRole('main').getByText('AMD').filter({ visible: true }).first()).toBeVisible();
      await sound(page, theme);

      await page.goto('/ask');
      const box = page.getByRole('textbox', { name: 'Message to Lyra' });
      await box.fill('What changed?');
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
      await sound(page, theme);

      for (const path of ['/feedback', '/telegram']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await sound(page, theme);
      }
    });
  });
}
