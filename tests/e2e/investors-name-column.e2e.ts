import { asReturningVisitor, expect, test } from './support';

/**
 * Walk of live 0.545.0 (20 Dec): with a manager opened on /investors at 375 wide, the company column was 36px,
 * so names broke mid-word ("Taiwa/n/Semic..."). The weight and the tag kept their whole width beside it. The
 * row now ends on one word and one short figure. Only layout can show the column is wide enough, so it is measured.
 */
test('an opened manager keeps a real name column at 375 wide', async ({ page, problems }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await asReturningVisitor(page);
  await page.addInitScript(() => window.localStorage.setItem('lyra.tourSeen', 'true'));
  await page.goto('/investors');
  await page.getByRole('region', { name: 'Managers' }).getByRole('button').first().click();

  // The name column of each row: the second part of the kit's ticker row, after the logo. The price and the small line
  // are read after the row is drawn and take room beside it, so the column is measured with whatever has arrived.
  const names = page.getByRole('dialog').locator('section[aria-label="The names today"] li > div:first-child > span:nth-child(2)');
  await expect(names.first()).toBeVisible();
  const columns = await names.evaluateAll((elements) =>
    elements.map((element) => {
      const broken: string[] = [];
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        for (const word of (text.textContent ?? '').matchAll(/\p{L}+/gu)) {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) broken.push(word[0]);
        }
      }
      return { width: Math.round(element.getBoundingClientRect().width), broken };
    }),
  );
  expect(columns.length).toBeGreaterThan(0);
  for (const { width, broken } of columns) {
    // It was 36px. A price and a line now sit beside the name (explore-investors-v3.html), and no word is cut in two.
    expect(width).toBeGreaterThanOrEqual(90);
    expect(broken).toEqual([]);
  }
  expect(problems).toEqual([]);
});
