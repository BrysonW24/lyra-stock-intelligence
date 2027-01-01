import { CHARTS } from '../../playwright.signed-in.config';
import { expect, started, test } from '../e2e/support';
import { reader, signIn } from './session';

// CHARTS uses the signed-in stand-in and blocks outside prices. Chromium covers each pair in the pictures job.
for (const width of [320, 375, 390, 768, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`daily portfolio and price provenance ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
      await page.addInitScript((chosen) => {
        localStorage.setItem('lyra-theme', chosen);
        localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      await signIn(page, reader('alerts-reader@example.test'));
      const checkFrame = async () => {
        expect(page.viewportSize()?.width, 'exact CSS viewport').toBe(width);
        await expect.poll(() => page.evaluate(() => ({ stored: localStorage.getItem('lyra-theme'), applied: document.documentElement.getAttribute('data-theme') })))
          .toEqual({ stored: theme, applied: theme === 'light' ? 'light' : null });
      };
      await page.goto(CHARTS + '/portfolio');
      await checkFrame();
      await expect(page.locator('main')).toContainText('NVDA', { timeout: 30_000 });
      await expect(page.locator('main')).toContainText(/Portfolio|Your holdings/);
      await expect(page.locator('[data-holdings-list]'), 'priced synthetic portfolio is ready').toBeVisible();
      const source = page.locator('[data-portfolio-source]');
      await expect(source).toBeVisible();
      await expect(source).toContainText(/Prices.*Yahoo Finance/i);
      // Mixed markets name each session separately. An intraday price carries its local exchange clock.
      await expect(source).toContainText(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b|\d{1,2}:\d{2} (?:New York|Sydney)/i);
      if (width < 640) {
        const opener = page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first();
        await expect(opener).toHaveAttribute('data-open-holding', /.+/);
        await started(opener);
        await opener.click();
        await expect(page.locator('[data-holding-page="NVDA"]')).toBeVisible();
        await page.getByRole('button', { name: 'Back to Portfolio' }).click();
        await expect(opener).toBeVisible();
      }
      await page.goto(CHARTS + '/tickers/NVDA');
      await checkFrame();
      const price = page.getByTestId('ticker-price');
      await expect(price).toBeVisible();
      // CHARTS deliberately refuses current quotes. Its saved NVDA bar has a
      // previous move of 1.8%, which must never appear as today's change.
      await expect(price).toContainText('US$188.00');
      await expect(price).toContainText(/At the last price Lyra read, (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}/);
      await expect(price).toContainText('The price could not be read just now');
      await expect(price).toContainText("So today's move is not shown.");
      await expect(price).not.toContainText(/%|Session open|At the close/);
      const tickerSource = page.getByTestId('ticker-source');
      await expect(tickerSource).toBeVisible();
      await expect(tickerSource).toContainText(/Prices: Yahoo Finance, (?:[A-Z][a-z]{2}(?: \d{1,2} [A-Z][a-z]{2})? close|\d{1,2}:\d{2} New York)/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow').toBe(true);
    });
  }
}
