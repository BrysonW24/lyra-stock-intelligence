import { asReturningVisitor, expect, test } from './support';

/**
 * Signed in with live data, the bar says how fresh the data is ("Data is 23 hours old" at its longest). On 18 Dec the
 * production bar at 640px with touch ran 31px past the screen and the whole page scrolled sideways; at 768 with touch
 * it was about 30px over. CI runs in demo mode, where Solo shows no such line, so this puts it in at its longest, with
 * ScanWords' own classes, and checks nothing leaves the screen.
 */
for (const width of [640, 767, 768, 1023, 1024]) {
  test.describe(`${width}px with touch, signed in with live data`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: true });

    test(`the header fits at ${width} with the scan line at its longest`, async ({ page }) => {
      await asReturningVisitor(page);
      await page.goto('/radar');
      const header = page.locator('header').first();
      await expect(header.getByRole('textbox', { name: 'Search a ticker' })).toBeVisible();

      const measured = await header.evaluate((root) => {
        const input = root.querySelector('input')!;
        const search = input.closest('.relative.flex')!;
        const row = search.parentElement!;
        if (!root.querySelector('[data-scan-words]')) {
          const line = document.createElement('span');
          line.className = 'hidden shrink-0 items-center gap-[6px] whitespace-nowrap text-sub sm:inline-flex font-semibold text-accent';
          line.innerHTML = '<span class="h-[7px] w-[7px] shrink-0 rounded-full bg-accent"></span>Data is 23 hours old';
          root.querySelector('[data-bar-end]')!.prepend(line);
        }
        return {
          rowWidth: row.clientWidth,
          rowScroll: row.scrollWidth,
          pageOverflow: document.documentElement.scrollWidth - innerWidth,
          searchWidth: input.getBoundingClientRect().width,
        };
      });
      expect(measured.rowScroll, 'nothing in the header is pushed past its edge').toBeLessThanOrEqual(measured.rowWidth + 1);
      expect(measured.pageOverflow, 'the page does not scroll sideways').toBeLessThanOrEqual(0);
      expect(measured.searchWidth, 'the search input has room to type in').toBeGreaterThanOrEqual(80);
    });
  });
}
