import type { Page } from '@playwright/test';

/** What goes wrong on a page whose words have grown: it scrolls sideways, or words are cut off, run off their box or end in dots. */
export const faults = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (over > 1) {
    const wide = [...document.querySelectorAll('[data-follows-text] *')].filter((one) => one.getBoundingClientRect().right > innerWidth + 1 && !one.closest('[data-tape]'));
    found.push(`scrolls ${over}px sideways: ${wide.slice(-3).map((one) => one.outerHTML.slice(0, 160)).join(' | ')}`);
  }
  for (const one of document.querySelectorAll<HTMLElement>('[data-follows-text] *')) {
    if (!one.innerText?.trim() || one.closest('[data-tape], .sr-only, [role="img"]')) continue;
    const { overflowY } = getComputedStyle(one);
    if ((overflowY === 'hidden' || overflowY === 'clip') && one.clientHeight > 1 && one.scrollHeight > one.clientHeight + 2) found.push(`cut off below: ${one.outerHTML.slice(0, 160)}`);
  }
  for (const table of document.querySelectorAll<HTMLElement>('[data-follows-text] table')) {
    const box = table.parentElement!;
    if (table.offsetWidth > box.clientWidth + 1 && getComputedStyle(box).overflowX === 'visible') found.push(`runs off its box: ${table.outerHTML.slice(0, 160)}`);
  }
  // A ticker, or the line that says where the prices come from, is never cut to dots.
  for (const one of document.querySelectorAll<HTMLElement>('[data-follows-text] *')) {
    if (one.childElementCount || one.scrollWidth <= one.clientWidth + 1 || getComputedStyle(one).textOverflow !== 'ellipsis') continue;
    if (/^[A-Z]{1,6}(\.AX)?$/.test(one.innerText.trim()) || one.closest('[data-moved-foot]')) found.push(`cut to dots: ${one.outerHTML.slice(0, 160)}`);
  }
  // The upright line of a row's bar starts under the words above it.
  for (const row of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-pair-row].grid-cols-subgrid')) {
    const line = row.children[1]?.firstElementChild;
    if (line && row.offsetWidth && line.getBoundingClientRect().top < row.children[0]!.getBoundingClientRect().bottom) found.push(`a line touches the words: ${row.outerHTML.slice(0, 160)}`);
  }
  return found;
});

/**
 * Faults `faults` does not see. Two as a reader found them on Radar at twice the text size (1 Jan 2027): a row's price
 * broken over two lines ("US$312" then ".80"), and the line beside the score with its words outside its own box, where
 * they ran into the words above and out of the card below. Two in the row with a bell (Watchlist, Portfolio): a figure
 * drawn over its ticker, and a bell left on a line of its own.
 */
export const rowFaults = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const drawn = (one: Node) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    return words;
  };
  // How many lines a price's own words are drawn on. A line under it (the day's move) can sit inside the same part, and it
  // is a line of its own by design, so only the price's own words are counted.
  const priceLines = (price: Element) => {
    const tops = new Set<number>();
    for (const part of price.childNodes) {
      if (part.nodeType !== Node.TEXT_NODE || !part.textContent?.trim()) continue;
      for (const line of drawn(part).getClientRects()) tops.add(Math.round(line.top));
    }
    return tops.size;
  };
  // Both kinds of row: the one with its reasons under it, and the one with a bell or that opens in place.
  for (const price of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-head-row] > :last-child .text-body, [data-follows-text] [data-figure-row] > [data-row-figure] .text-body')) {
    const lines = priceLines(price);
    if (lines > 1) found.push(`a price is broken over ${lines} lines: ${price.innerText}`);
  }
  for (const label of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-score-label]')) {
    const box = label.getBoundingClientRect();
    const words = drawn(label).getBoundingClientRect();
    if (box.height && (words.top < box.top - 4 || words.bottom > box.bottom + 4)) found.push(`the line beside the score has words outside its box: ${label.innerText}`);
  }
  // Two boxes share a line when they overlap by more than a sliver of its height.
  const sameLine = (one: DOMRect, other: DOMRect) => Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 6;
  for (const row of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-figure-row]')) {
    const name = row.children[1]?.querySelector('a, span') ?? row.children[1];
    const figure = row.querySelector(':scope > [data-row-figure]')?.getBoundingClientRect();
    if (!row.offsetWidth || !name || !figure) continue;
    const ticker = drawn(name).getBoundingClientRect();
    if (figure.width && sameLine(ticker, figure) && figure.left < ticker.right - 1) found.push(`a figure is drawn over its ticker: ${row.children[1]!.textContent}`);
    const bell = row.querySelector(':scope > [data-row-bell]')?.getBoundingClientRect();
    // Only the wrapping line can leave a bell alone. Where the row is still a grid the bell is centred on the symbol and the
    // company together, and under a long company it need not meet the ticker's own line.
    if (bell && getComputedStyle(row).display === 'flex' && !sameLine(bell, ticker) && !(figure.width && sameLine(bell, figure))) found.push(`a bell is on a line of its own: ${row.children[1]!.textContent}`);
  }
  return found;
});

/** A large figure with no space in it ("US$1,029.95") that is broken over two lines, seen on Charts at 320 (1 Jan 2027). */
export const brokenFigures = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-follows-text] .text-figure')]
  .filter((one) => one.innerText.trim() && !/\s/.test(one.innerText.trim()))
  .filter((one) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size > 1;
  })
  .map((one) => one.innerText));

/** Words held to one line that run past the edge of their card, which the page itself does not scroll for. */
export const pastCard = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-follows-text] .terminal-panel *')]
  .filter((one) => !one.childElementCount && one.innerText?.trim() && getComputedStyle(one).whiteSpace === 'nowrap' && !one.closest('.sr-only, [role="img"], svg, .overflow-x-auto, [data-tape]'))
  .filter((one) => one.getBoundingClientRect().right > one.closest('.terminal-panel')!.getBoundingClientRect().right + 1)
  .map((one) => one.outerHTML.slice(0, 160)));

/** Words that leave their glass card on Welcome, which hides what runs off the page's side instead of scrolling to it. */
export const pastGlass = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-follows-text] .w-glass *')]
  .filter((one) => [...one.childNodes].some((part) => part.nodeType === 3 && part.textContent!.trim()) && one.offsetWidth > 1 && !one.closest('.sr-only, [role="img"], svg, .overflow-x-auto, [data-keeps-size]'))
  .filter((one) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    const [drawn, card] = [words.getBoundingClientRect(), one.closest('.w-glass')!.getBoundingClientRect()];
    return drawn.right > card.right + 1 || drawn.left < card.left - 1;
  })
  .map((one) => one.outerHTML.slice(0, 160)));

/** The size the first of these words is drawn at. */
export const biggest = (page: Page, look: string) => page.locator(`[data-follows-text] ${look}`).filter({ visible: true }).first().evaluate((one) => parseFloat(getComputedStyle(one).fontSize));
