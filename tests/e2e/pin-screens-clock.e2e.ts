import { expect, test } from './support';
import { CLOCK, HOME_BAR, drawn, withClockAndHomeBar } from './phone-insets';

/**
 * The PIN screens on a phone with its own clock and home bar. On 27 Dec 2026 the founder's iPhone drew its clock over
 * the mark on Sign in, and the last line sat at the bottom edge. This build has no accounts, so each page shows its
 * short form. On Sign in, Forgot your PIN and Choose a new PIN the frame around it is the one an account gets.
 */
for (const path of ['/auth/login', '/auth/signup', '/auth/forgot-pin', '/auth/new-pin']) {
  test(`${path} keeps clear of the phone's clock and home bar`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await withClockAndHomeBar(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const at = await drawn(page);
    expect(at.first, 'the first thing drawn, from the top').toBeGreaterThanOrEqual(CLOCK + 8);
    expect(at.page - at.last, 'room under the last thing drawn').toBeGreaterThanOrEqual(HOME_BAR + 8);
  });
}
