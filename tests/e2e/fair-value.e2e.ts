import { asReturningVisitor, expect, test } from './support';

/** The picture of a fair-value estimate (stock-fair-value-marks-v3.html), measured in the visual library: its words clear of each other and of today's line, and inside its card. */
for (const width of [320, 375, 1280]) {
  test(`a fair-value estimate and its words fit at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await asReturningVisitor(page);
    await page.goto('/visual-library');
    const pictures = page.getByTestId('fair-value-ranges');
    await expect(pictures.first()).toBeVisible();
    await expect(pictures).toHaveCount(3);
    for (const picture of await pictures.all()) {
      const found = await picture.evaluate((node) => {
        const box = (part: Element) => { const { left, right, top, bottom } = part.getBoundingClientRect(); return { left, right, top, bottom }; };
        const all = (mark: string) => [...node.querySelectorAll(mark)].map((part) => ({ says: part.textContent ?? '', ...box(part) }));
        return { names: all('[data-range-group] b'), words: all('small'), none: all('[data-no-range]'), bars: all('[data-range]'), today: box(node.querySelector('[data-today]')!), card: box(node) };
      });
      const words = [...found.names, ...found.words];
      const meet = (a: Omit<(typeof words)[number], 'says'>, b: typeof a) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      for (const [place, word] of words.entries()) {
        expect(word.left, `${word.says} starts inside`).toBeGreaterThanOrEqual(found.card.left - 1);
        expect(word.right, `${word.says} ends inside`).toBeLessThanOrEqual(found.card.right + 1);
        for (const other of words.slice(place + 1)) expect(meet(word, other), `${word.says} is clear of ${other.says}`).toBe(false);
      }
      for (const word of [...found.names, ...found.none]) expect(meet(word, found.today), `${word.says} is clear of today's line`).toBe(false);
      for (const bar of found.bars) {
        expect(bar.right - bar.left, 'a range can be seen').toBeGreaterThanOrEqual(2);
        expect(bar.right, 'a range ends inside').toBeLessThanOrEqual(found.card.right + 1);
      }
    }
  });
}
