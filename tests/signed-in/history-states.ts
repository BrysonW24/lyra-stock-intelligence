import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { phoneFit } from './fall-states';
import { openNvdaHolding } from './holding-states';
import { reader } from './session';

/** The history of a holding and All changes (holding-history-v3.html). The kept record is answered here with the drawing's made-up figures. */
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const lot = (symbol: string, shares: number, price: number, over = {}) => ({ symbol, shares, price, fee: 5, day: ago(95).slice(0, 10), currency: 'USD', held: true, ...over });
const CHANGES = [
  { id: 1, lot: 'a', kind: 'added', before: null, after: lot('NVDA', 10, 130), at: ago(140) },
  { id: 2, lot: 'b', kind: 'added', before: null, after: lot('NVDA', 12, 128), at: ago(90) },
  { id: 3, lot: 'b', kind: 'changed', before: lot('NVDA', 12, 128), after: lot('NVDA', 10, 128), at: ago(76) },
  { id: 4, lot: 'd', kind: 'changed', before: lot('BHP.AX', 1_234_567.1234, 44.1, { currency: 'AUD', day: null }), after: lot('BHP.AX', 1_234_567.1234, 41.4, { currency: 'AUD' }), at: ago(40) },
  { id: 5, lot: 'c', kind: 'removed', before: lot('CBA.AX', 20, 158, { currency: 'AUD' }), after: null, at: ago(26) },
  { id: 6, lot: 'b', kind: 'changed', before: lot('NVDA', 10, 128), after: lot('NVDA', 6, 128), at: ago(12) },
];
const HELD = [{ lot: 'a', symbol: 'NVDA', shares: 10 }, { lot: 'b', symbol: 'NVDA', shares: 6 }];
const answers = (json: unknown, status = 200) => async (page: Page) => {
  await page.route('**/api/portfolio/history', (route) => route.fulfill({ status, json }));
};
const READY = answers({ ok: true, changes: CHANGES, held: HELD });

const fits = async (page: Page, screen: string, ...says: string[]) => {
  const shown = page.locator(screen);
  for (const words of says) await expect(shown).toContainText(words, { timeout: 45_000 });
  await phoneFit(page, shown);
};
const one = (entry: number | null, ...says: string[]) => async (page: Page) => {
  await (await openNvdaHolding(page)).getByRole('button', { name: /History of NVDA/ }).click();
  if (entry !== null) await page.locator(`[data-entry="${entry}"] button`).click({ timeout: 45_000 });
  await fits(page, '[data-holding-history]', ...says);
};
const all = (entry: number | null, ...says: string[]) => async (page: Page) => {
  if (entry !== null) await page.locator(`[data-entry="${entry}"] button`).click({ timeout: 45_000 });
  await fits(page, '[data-all-changes]', ...says);
};

const holding = { path: '/portfolio', user: reader('alerts-reader@example.test'), before: READY };
const list = { path: '/portfolio/history', user: reader('alerts-reader@example.test'), before: READY };
export const HISTORY_STATES = [
  { ...holding, name: 'history-of-a-holding', darkToo: true, open: one(null, '16 shares', 'Every entry, newest first') },
  { ...holding, name: 'history-a-change', darkToo: true, open: one(3, 'Before', 'Not changed', 'Lyra keeps what changed, not why.') },
  { ...holding, name: 'history-before-it-was-kept', before: answers({ ok: true, changes: [], held: HELD }), open: one(null, 'Your history starts on 1 Jan 2027.') },
  { ...holding, name: 'history-did-not-load', before: answers({ ok: false }, 503), open: one(null, 'Your history did not load.') },
  { ...list, name: 'all-changes', darkToo: true, open: all(null, 'CBA.AX', 'Removed') },
  { ...list, name: 'all-changes-two-at-once', open: all(4, 'No day', 'Price paid') },
  { ...list, name: 'all-changes-none', before: answers({ ok: true, changes: [], held: [] }), open: all(null, 'No changes kept yet') },
];
