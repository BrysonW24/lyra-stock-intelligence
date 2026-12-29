import { expect, started, test } from '../e2e/support';
import { reader, signIn } from './session';

/** Explicit opt-in only; ordinary pictures runs skip this fictional matrix. */
test.skip(process.env.LYRA90_PORTFOLIO !== '1', 'Run explicitly with LYRA90_PORTFOLIO=1 and this file path');
for (const width of [320, 375, 390, 768, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`daily portfolio and price provenance ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
      await page.addInitScript((chosen) => localStorage.setItem('lyra-theme', chosen), theme);
      await signIn(page, reader('alerts-reader@example.test'));
      const checkFrame = async () => {
        expect(page.viewportSize()?.width, 'exact CSS viewport').toBe(width);
        await expect.poll(() => page.evaluate(() => ({ stored: localStorage.getItem('lyra-theme'), applied: document.documentElement.getAttribute('data-theme') })))
          .toEqual({ stored: theme, applied: theme === 'light' ? 'light' : null });
      };
      await page.goto('/portfolio');
      await checkFrame();
      await expect(page.locator('main')).toContainText('NVDA', { timeout: 30_000 });
      await expect(page.locator('main')).toContainText(/Portfolio|Your holdings/);
      await expect(page.locator('[data-holdings-list]'), 'priced synthetic portfolio is ready').toBeVisible();
      const source = page.locator('main').getByText(/Prices at the last close, \d{4}-\d{2}-\d{2}.*(?:Yahoo|sample|source)/i).first();
      await expect(source, 'portfolio must name its close day and price source').toBeVisible();
      if (width < 640) {
        const opener = page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first();
        await expect(opener).toHaveAttribute('data-open-holding', /.+/);
        await started(opener);
        await opener.click();
        await expect(page.locator('[data-holding-page="NVDA"]')).toBeVisible();
        await page.getByRole('button', { name: 'Back to Portfolio' }).click();
        await expect(opener).toBeVisible();
      }
      await page.goto('/tickers/NVDA');
      await checkFrame();
      const price = page.getByTestId('price-as-of').or(page.locator('main').getByText(/(?:as of close|Open session), (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i)).filter({ visible: true }).first();
      await expect(price, 'stock price must expose its session date').toContainText(/(?:as of|Open session).*?(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d{4})/i);
      const sourceButton = page.getByRole('button', { name: 'Where the price comes from' }).first();
      await started(sourceButton);
      await sourceButton.click();
      await expect(page.getByText(/Source\./).filter({ visible: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow').toBe(true);
    });
  }
}
