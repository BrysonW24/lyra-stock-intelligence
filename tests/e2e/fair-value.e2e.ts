import { asReturningVisitor, expect, test } from './support';

/** The picture of a fair-value estimate (stock-fair-value-marks-v3.html), measured in the visual library: its words clear of each other and of today's line, and inside its card. */
for (const width of [320, 375, 1280]) {
  test(`a fair-value estimate and its words fit at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await asReturningVisitor(page);
    await page.goto('/visual-library');
    const pictures = page.getByTestId('fair-value-ranges');
    await expect(pictures.first()).toBeVisible();
    await expect(pictures).toHaveCount(4);
    const narrow = pictures.filter({ hasText: '24 similar companies' });
    await expect(narrow).toHaveCount(1);
    await expect(narrow.locator('[data-foot-price]')).toHaveText(['US$140.00', 'US$140.30']);
    // While it loads, the card holds the room its picture takes from what Lyra keeps today, so the page does not jump.
    const held = page.getByRole('status').filter({ hasText: 'Working out the ranges' }).locator('xpath=..').locator('[data-skeleton]').nth(1);
    const stored = pictures.filter({ hasText: '23 Dec US$183' }).filter({ hasText: '8 similar companies' }).last();
    expect(Math.abs((await held.boundingBox())!.height - (await stored.boundingBox())!.height), 'the room held while it loads').toBeLessThanOrEqual(2);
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

/** Three columns of figures beside a long name, on the smallest phone: each figure stands clear of the one before it, so two never read as one number. */
for (const width of [320, 375, 1280]) {
  test(`the similar companies' figures stay apart beside a long name at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await asReturningVisitor(page);
    await page.goto('/visual-library');
    const table = page.getByRole('table').filter({ hasText: 'Example Semiconductors' });
    await expect(table).toHaveCount(1);
    await expect(table.getByRole('row').filter({ hasText: 'Example Semiconductors' }).getByRole('cell')).toHaveText(['2.5', '120.3', '118.8']);
    const { rows, right, edge } = await table.evaluate((node) => {
      // The words themselves, not the cells around them.
      const inked = (cell: Element) => { const words = document.createRange(); words.selectNodeContents(cell); const { left, right } = words.getBoundingClientRect(); return { says: cell.textContent ?? '', left, right }; };
      const card = node.closest('section')!;
      return {
        rows: [...node.querySelectorAll('tr')].map((row) => [...row.children].filter((cell) => cell.textContent).map(inked)),
        right: node.getBoundingClientRect().right,
        edge: card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight),
      };
    });
    expect(rows).toHaveLength(7);
    if (width === 1280) {
      const company = table.getByRole('rowheader', { name: 'Example Semiconductors' });
      expect(await company.evaluate((th) => th.getBoundingClientRect().width)).toBeGreaterThanOrEqual(100);
    }
    for (const row of rows) for (const [at, cell] of row.slice(1).entries()) expect(cell.left - row[at]!.right, `${cell.says} is clear of ${row[at]!.says}`).toBeGreaterThanOrEqual(7.5);
    expect(right, 'the table ends inside its card').toBeLessThanOrEqual(edge + 1);
  });
}
