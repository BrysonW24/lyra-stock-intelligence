import type { Page } from '@playwright/test';
import { asReturningVisitor, expect, expectNoCrash, test } from './support';

/**
 * A browser whose reader set its text to twice the usual size. Home, a stock's page, Radar, Portfolio and the watchlist grow
 * their words with it, and nothing runs off the side or is cut off by its box. A page that does not follow the setting yet is as it was.
 * An iPhone's own setting is read another way (text-size.test.ts), and needs a real iPhone to check.
 */
test.use({ launchOptions: { args: ['--blink-settings=defaultFontSize=32'] } });

const faults = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (over > 1) {
    const wide = [...document.querySelectorAll('[data-follows-text] *')].filter((one) => one.getBoundingClientRect().right > innerWidth + 1 && !one.closest('[data-tape]'));
    found.push(`scrolls ${over}px sideways: ${wide.slice(-3).map((one) => one.outerHTML.slice(0, 160)).join(' | ')}`);
  }
  for (const one of document.querySelectorAll<HTMLElement>('[data-follows-text] *')) {
    if (!one.innerText?.trim() || one.closest('[data-tape], .sr-only, [role="img"]')) continue;
    const { overflowY } = getComputedStyle(one);
    if ((overflowY === 'hidden' || overflowY === 'clip') && one.clientHeight > 1 && one.scrollHeight > one.clientHeight + 2) found.push(`cut off below: ${one.outerHTML.slice(0, 160)}`);
  }
  return found;
});
const biggest = (page: Page, look: string) => page.locator(`[data-follows-text] ${look}`).filter({ visible: true }).first().evaluate((one) => parseFloat(getComputedStyle(one).fontSize));

for (const width of [320, 375, 430, 1280]) {
  for (const [name, path] of [['Home', '/'], ["a stock's page", '/tickers/NVDA'], ['a stock Lyra does not scan', '/tickers/ZZZZQQ']] as const) {
    test(`${name} holds twice the text at ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await asReturningVisitor(page);
      await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
      await expect(page.locator('[data-follows-text]')).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoCrash(page);
      await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
      if (path !== '/tickers/ZZZZQQ') expect(await biggest(page, '.text-body')).toBe(32);
      expect(await faults(page)).toEqual([]);
    });
  }
}

/** The largest any of these words is drawn. A list's first one can sit in a chart, which keeps its size. */
const largest = (page: Page, look: string) => page.locator(`[data-follows-text] ${look}`).filter({ visible: true }).evaluateAll((all) => Math.max(...all.map((one) => parseFloat(getComputedStyle(one).fontSize))));

for (const width of [320, 375, 430, 1280]) {
  for (const [name, path, word] of [['Radar', '/radar', "Today's scan"], ['Portfolio', '/portfolio', 'NVDA'], ['the watchlist', '/watchlist', 'NVDA']] as const) {
    test(`${name} holds twice the text at ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await asReturningVisitor(page);
      await page.addInitScript(() => {
        const names = ['NVDA', 'AMD', 'MSFT', 'BHP.AX'];
        localStorage.setItem('lyra.tourSeen', 'true');
        localStorage.setItem('lyra.portfolio.holdings', JSON.stringify(names.map((symbol) => ({ symbol, quantity: 1250, averageBuyPrice: 100, purchaseDate: '2026-01-05' }))));
        localStorage.setItem('lyra.watchlist.items', JSON.stringify(names.map((symbol, place) => ({ symbol, targetBuyPrice: 100 + place, targetSignalScore: 70 }))));
      });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
      await expect(page.locator('[data-follows-text]').getByText(word).filter({ visible: true }).first()).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoCrash(page);
      await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
      expect(await largest(page, '.text-sub')).toBe(28);
      expect(await faults(page)).toEqual([]);
    });
  }
}

test('a page that does not follow the setting yet keeps its size', async ({ page }) => {
  await asReturningVisitor(page);
  await page.goto('/account');
  await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
  await expect(page.locator('[data-follows-text]')).toHaveCount(0);
  expect(await page.locator('main .text-body').filter({ visible: true }).first().evaluate((one) => getComputedStyle(one).fontSize)).toBe('16px');
});
