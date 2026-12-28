import { expect, expectNoCrash, test } from '../e2e/support';
import { signIn } from './session';
import { TOP_BAR_STATES } from './top-bar-states';

// The app uses a compact root font. Measure the link and hit-test its edges in CSS pixels.
test('the full watchlist ticker has a usable target inside its cell', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  const state = TOP_BAR_STATES.find((item) => item.name === 'top-bar-menu-full-view')!;
  await signIn(page, state.user);
  if (!('before' in state)) throw new Error('Missing full watchlist setup');
  await state.before(page);
  await page.goto(state.path);
  await expectNoCrash(page);
  const link = page.locator('[data-watch-table] a[href="/tickers/NVDA"]:visible').first();
  await expect(link).toBeVisible();
  await link.scrollIntoViewIfNeeded();
  const hits = await link.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const radius = (matchMedia('(pointer: coarse)').matches ? 22 : 12);
    const reaches = (dx: number, dy: number) =>
      document.elementFromPoint(left + width / 2 + dx, top + height / 2 + dy)?.closest('a') === el;
    return width >= radius * 2 && height >= radius * 2 &&
      [-radius + 0.5, 0, radius - 0.5].every((offset) => reaches(0, offset) && reaches(offset, 0));
  });
  expect(hits).toBe(true);
});
