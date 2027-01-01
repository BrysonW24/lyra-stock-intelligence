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
 * Two faults `faults` does not see, as a reader found them on Radar at twice the text size (1 Jan 2027): a row's price
 * broken over two lines ("US$312" then ".80"), and the line beside the score with its words outside its own box, where
 * they ran into the words above and out of the card below.
 */
export const rowFaults = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const drawn = (one: Element) => {
    const words = document.createRange();
    words.selectNodeContents(one);
    return words;
  };
  for (const price of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-head-row] > :last-child .text-body')) {
    const lines = new Set([...drawn(price).getClientRects()].map((line) => Math.round(line.top)));
    if (lines.size > 1) found.push(`a price is broken over ${lines.size} lines: ${price.innerText}`);
  }
  for (const label of document.querySelectorAll<HTMLElement>('[data-follows-text] [data-score-label]')) {
    const box = label.getBoundingClientRect();
    const words = drawn(label).getBoundingClientRect();
    if (box.height && (words.top < box.top - 4 || words.bottom > box.bottom + 4)) found.push(`the line beside the score has words outside its box: ${label.innerText}`);
  }
  return found;
});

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
