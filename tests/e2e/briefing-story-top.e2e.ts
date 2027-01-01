import { asReturningVisitor, expect, test } from './support';

/**
 * A headline's link opens its story in a view of its own (/briefing?story=...), at the top of the page. The top bar
 * stays over the page, so on the shortest phone the view's name must start under it.
 */
test('a story\'s address opens at the top of the page, clear of the top bar, on the shortest phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 553 });
  await asReturningVisitor(page);
  await page.goto('/briefing?story=2026-12-23.none');
  const bar = page.locator('header.sticky').first();
  await expect(bar).toBeVisible();
  const name = page.getByRole('heading', { level: 1, name: 'AI Briefing' });
  await expect(name).toBeVisible();
  const bottom = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
  expect(bottom).toBeGreaterThan(40);
  expect((await name.boundingBox())!.y).toBeGreaterThanOrEqual(bottom);
});
