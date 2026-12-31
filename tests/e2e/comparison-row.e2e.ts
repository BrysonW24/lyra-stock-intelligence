import { asReturningVisitor, expect, test } from './support';

/**
 * A chosen name's row on Compare names (Lyra-craft, 27 Dec). With a real day in it the price took the row and the
 * company was left about a letter a line at 320, so one row filled most of the screen. The sample a visitor compares
 * prints no day, so a page opened here never showed it: the longest words a real row prints are put in the rows first,
 * and the rows are then measured. Only a browser lays this out.
 */
const LONGEST = [
  { company: 'Taiwan Semiconductor Manufacturing', price: 'US$1,234.56', move: '-12.3% Wed' },
  { company: 'Interactive Communications Technologies', price: 'US$176.32', move: '+1.2% Tue 8 Dec' },
];

for (const width of [320, 375, 390]) {
  test(`a chosen name keeps its company, price and day whole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await asReturningVisitor(page);
    await page.goto('/comparison');
    for (const symbol of ['NVDA', 'CRWD']) {
      await page.getByLabel('Add a name').fill(symbol);
      await page.getByRole('button', { name: `Add ${symbol}`, exact: true }).click();
    }
    const rows = page.getByRole('region', { name: 'Chosen names' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);

    const read = await rows.evaluateAll((items, longest) => {
      items.forEach((item, place) => {
        const words = longest[place]!;
        item.querySelector('[data-row-company] span')!.textContent = words.company;
        const [price, move] = item.querySelectorAll('[data-row-price] span');
        price!.textContent = words.price;
        move!.textContent = words.move;
      });
      return items.map((item) => {
        const frame = item.getBoundingClientRect();
        const faults: string[] = [];
        // Every word on one line of its own box: a word drawn in two pieces has two boxes.
        const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          const text = node.textContent ?? '';
          for (const word of text.matchAll(/\S+/g)) {
            const range = document.createRange();
            const from = word.index ?? 0;
            range.setStart(node, from);
            range.setEnd(node, from + word[0].length);
            const boxes = [...range.getClientRects()].filter((box) => box.width > 0);
            if (boxes.length > 1) faults.push(`"${word[0]}" is broken over ${boxes.length} lines`);
            if (boxes.some((box) => box.left < frame.left - 1 || box.right > frame.right + 1)) faults.push(`"${word[0]}" runs out of the row`);
          }
        }
        // The words of the row stand clear of each other.
        const boxOf = (part: Element) => {
          const range = document.createRange();
          range.selectNodeContents(part);
          return range.getBoundingClientRect();
        };
        const company = item.querySelector('[data-row-company]')!;
        const price = item.querySelector('[data-row-price]')!;
        const [a, b] = [boxOf(company), boxOf(price)];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1) faults.push('the company and the price overlap');
        const cross = item.querySelector('button')!.getBoundingClientRect();
        if (cross.width < 44 || cross.height < 44) faults.push(`the cross is ${Math.round(cross.width)} by ${Math.round(cross.height)}`);
        return { faults, height: Math.round(frame.height) };
      });
    }, LONGEST);

    for (const row of read) {
      expect(row.faults).toEqual([]);
      // Three lines of company at most beside the price, or two under it. A letter a line was most of the screen.
      expect(row.height).toBeLessThanOrEqual(130);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'the page slides sideways').toBeLessThanOrEqual(0);
  });
}
