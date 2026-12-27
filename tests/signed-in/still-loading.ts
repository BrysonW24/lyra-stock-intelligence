import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';

/**
 * A page while it loads, held still long enough for a picture. None of these pages is told to wait: each is the
 * page's own first moment, as the server sends it, kept on screen because what would replace it never arrives.
 */

/** The page's scripts arrive empty, so it stays as the server drew it: a screen that asks for its facts itself shows its outlines. */
export const beforeItRuns = (page: Page) =>
  page.route((url) => url.pathname.startsWith('/_next/static/') && url.pathname.endsWith('.js'), (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));

/**
 * For a page the server is still putting together: only the first part of its answer, which is the page's loading.tsx.
 * The server sends what comes later in hidden boxes of its own, so the answer is cut at the first one.
 */
export const firstPartOnly = (path: string) => async (page: Page) => {
  await beforeItRuns(page);
  await page.route((url) => url.pathname === path, async (route) => {
    // A link to this page on the one before it asks for the page ahead of a tap: that is not the page opening.
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const answer = await response.text();
    const later = answer.search(/<div hidden(?:="")? id="S:/);
    expect(later, `${path} came in one part, so it showed no wait`).toBeGreaterThan(0);
    return route.fulfill({ response, body: answer.slice(0, later) });
  });
};

/** A grey outline: every one of them pulses twice (PULSE_TWICE, src/components/phone/Figure.tsx). */
const OUTLINE = '[class*="pulse_2s"]';

/** A page that is loading has few words on purpose, so it is asked for its outlines and its name for a screen reader, not for words. */
export async function expectOutlines(page: Page, wait = 10_000) {
  await expect
    .poll(() => page.locator('main').first().locator(OUTLINE).filter({ visible: true }).count(), { message: 'the page shows no outlines while it loads', timeout: wait })
    .toBeGreaterThan(2);
}
