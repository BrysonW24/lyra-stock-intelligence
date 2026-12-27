import type { Page } from '@playwright/test';

/** An iPhone's own clock and home bar, as the app sees them: 59px above and 34px below at 375 (iPhone 15). */
export const CLOCK = 59;
export const HOME_BAR = 34;

/** Gives the page an iPhone's clock and home bar. Only Chromium can pretend to have them. */
export async function withClockAndHomeBar(page: Page) {
  const chrome = await page.context().newCDPSession(page);
  await chrome.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: CLOCK, topMax: CLOCK, bottom: HOME_BAR, bottomMax: HOME_BAR, left: 0, leftMax: 0, right: 0, rightMax: 0 } });
}

/** Where the first and last thing drawn in the page's main part start and end, in pixels from the top of the page. */
export const drawn = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const things = [...main.querySelectorAll<HTMLElement>('h1, h2, p, a, button, input, svg')].map((thing) => thing.getBoundingClientRect()).filter((at) => at.width > 1 && at.height > 1);
    return { first: Math.min(...things.map((at) => at.top)) + window.scrollY, last: Math.max(...things.map((at) => at.bottom)) + window.scrollY, page: document.documentElement.scrollHeight };
  });
