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
      await page.goto('/portfolio');
      await expect(page.locator('main')).toContainText('NVDA', { timeout: 30_000 });
      await expect(page.locator('main')).toContainText(/Portfolio|Your holdings/);
      const source = page.locator('main').getByText(/(?:close|Prices from|as of).*?(?:Yahoo|sample|Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d{4})/i).first();
      await expect(source, 'portfolio must expose a dated close or named price source').toBeVisible();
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
      const price = page.getByTestId('price-as-of').filter({ visible: true }).first();
      await expect(price, 'stock price must expose its session date').toContainText(/as of.*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d{4})/i);
      await expect(page.locator('main')).toContainText(/(?:Yahoo|sample|Source|source)/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow').toBe(true);
    });
  }
}
