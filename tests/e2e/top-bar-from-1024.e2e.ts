import { asReturningVisitor, expect, test } from './support';

/**
 * The daily (Simple) view has one laptop bar, with its sections as words, from 1024 up. It used to change at 1280, so
 * a laptop window under that got an older bar and the phone's bottom menu. Run in Chrome's engine and in Safari's
 * (playwright.config.ts), with touch, and with the line about how fresh the data is at its widest.
 */
const LONGEST_MARKS = ['Scanned 59 min ago', 'Data is 23 hours old'];

for (const width of [1024, 1180, 1279]) {
  test(`at ${width} the bar has its words, fits, and the bottom menu is gone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await asReturningVisitor(page);
    await page.goto('/watchlist');
    const header = page.locator('header').first();
    const sections = header.getByRole('navigation', { name: 'Sections' });
    for (const word of ['Home', 'Watchlist', 'Portfolio', 'Updates', 'Ask', 'Explore']) await expect(sections.getByText(word, { exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();

    for (const words of LONGEST_MARKS) {
      const at = await header.evaluate((root, mark) => {
        const row = root.querySelector('input')!.closest('.relative.flex')!.parentElement!;
        root.querySelector('[data-test-mark]')?.remove();
        // Solo on demo data says nothing here, so the line goes in with ScanWords' own classes, in its heavier weight.
        // It goes where the shell puts it: first in the group at the right edge.
        const line = document.createElement('span');
        line.dataset.testMark = '';
        line.className = 'hidden shrink-0 items-center gap-[6px] whitespace-nowrap text-sub sm:inline-flex font-semibold text-accent';
        line.innerHTML = `<span class="h-[7px] w-[7px] shrink-0 rounded-full bg-accent"></span>${mark}`;
        root.querySelector('[data-bar-end]')!.prepend(line);
        const pressed = [...root.querySelectorAll<HTMLElement>('a[href], button')].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
        return {
          row: row.scrollWidth - row.clientWidth,
          page: document.documentElement.scrollWidth - innerWidth,
          search: root.querySelector('input')!.getBoundingClientRect().width,
          small: pressed.filter((box) => box.width < 43.5 || box.height < 43.5).length,
        };
      }, words);
      expect(at.row, `nothing pushed past the bar with "${words}"`).toBeLessThanOrEqual(1);
      expect(at.page, 'the page does not scroll sideways').toBeLessThanOrEqual(0);
      expect(at.search, 'room to type a ticker').toBeGreaterThanOrEqual(120);
      expect(at.small, 'press areas under 44').toBe(0);
    }

    // The way to Full is in the account menu, at every width.
    await header.getByRole('button', { name: 'Account menu' }).click();
    const full = page.getByRole('radio', { name: 'Full', exact: true });
    await expect(full).toHaveCount(1);
    await expect(full).toBeVisible();
  });
}

test('under 1024 the bottom menu stays, and Full view keeps it until its side rail at 1280', async ({ page }) => {
  await asReturningVisitor(page);
  await page.setViewportSize({ width: 1023, height: 800 });
  await page.goto('/watchlist');
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await expect(page.locator('header').first().getByRole('navigation', { name: 'Sections' })).toBeHidden();

  await page.context().addCookies([{ name: 'lyra_view', value: 'full', domain: 'localhost', path: '/' }]);
  await page.setViewportSize({ width: 1279, height: 800 });
  await page.goto('/watchlist');
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
});
