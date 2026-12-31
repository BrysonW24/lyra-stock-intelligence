// @vitest-environment jsdom
/** Insider lines that are not purchases or sales: kept with what the code means, and never counted as either. Made-up filings. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));

import { InsiderFilingsPanel } from '@/components/tickers/InsiderFilingsPanel';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { parseForm4Other, parseForm4Trades, readForm4FromSec } from '@/lib/sec/form4';
import { FORM4_CODES, otherForm4Lines } from '@/lib/sec/form4-codes';

afterEach(cleanup);
beforeEach(() => store.clear());

const NOW = Date.parse('2026-12-13T00:00:00Z');
const tx = (code: string, shares: string, direction: string, day = '2026-12-01', price = '10') => `<nonDerivativeTransaction>
  <transactionDate><value>${day}</value></transactionDate><transactionCoding><transactionCode>${code}</transactionCode></transactionCoding>
  <transactionAmounts><transactionShares><value>${shares}</value></transactionShares>
  <transactionPricePerShare><value>${price}</value></transactionPricePerShare>
  <transactionAcquiredDisposedCode><value>${direction}</value></transactionAcquiredDisposedCode></transactionAmounts></nonDerivativeTransaction>`;
const form = (...rows: string[]) => `<ownershipDocument><nonDerivativeTable>${rows.join('')}</nonDerivativeTable></ownershipDocument>`;
const sec = (xml: string) => (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.endsWith('company_tickers.json')) return Response.json({ 0: { ticker: 'TEST', cik_str: 77 } });
  if (url.includes('/submissions/')) {
    return Response.json({ cik: 77, tickers: ['TEST'], filings: { recent: { form: ['4'], filingDate: ['2026-12-05'], accessionNumber: ['0000000077-26-000001'], primaryDocument: ['own.xml'] } } });
  }
  return new Response(xml);
}) as typeof fetch;

it('never reads any other code as a purchase or a sale, whatever its direction or price', () => {
  for (const code of Object.keys(FORM4_CODES)) {
    for (const direction of ['A', 'D']) {
      const xml = form(tx(code, '100', direction));
      expect(parseForm4Trades(xml)).toEqual([]);
      expect(parseForm4Other(xml)).toEqual([{ date: '2026-12-01', code, meaning: FORM4_CODES[code], direction: direction === 'A' ? 'in' : 'out', shares: 100 }]);
    }
  }
  expect(FORM4_CODES).not.toHaveProperty('P');
  expect(FORM4_CODES).not.toHaveProperty('S');
});

it('leaves purchases and sales out of the other lines, even one that cannot be used', () => {
  expect(parseForm4Other(form(tx('P', '5', 'A'), tx('S', '5', 'D'), tx('P', '5', 'D'), tx('S', '', 'D')))).toEqual([]);
});

it('keeps an unlisted code as written, and says nothing the form does not', () => {
  expect(parseForm4Other(form(tx('Q', '', '')))).toEqual([{ date: '2026-12-01', code: 'Q', meaning: null, direction: null, shares: null }]);
  expect(parseForm4Other(form(tx('', '5', 'A')))).toEqual([]);
});

it('adds up shares by code and direction, and not when a line has no count', () => {
  const line = { filed: '2026-12-05', url: 'u', date: null, meaning: 'Gift', code: 'G', shares: 10 };
  expect(otherForm4Lines([{ ...line, direction: 'out' }, { ...line, direction: 'in' }, { ...line, direction: 'out' }])).toEqual(['Gift (G): 20 shares given up', 'Gift (G): 10 shares received']);
  expect(otherForm4Lines([{ ...line, direction: 'out' }, { ...line, direction: 'out', shares: null }])).toEqual(['Gift (G): share count not given']);
});

it('shows an award under what is not counted, while the answer stays no purchases or sales', async () => {
  const read = await readForm4FromSec('TEST', { nowMs: NOW, spacingMs: 0, fetchImpl: sec(form(tx('A', '1,000', 'A', '2026-12-01', '0'), tx('F', '300', 'D', '2027-01-01'))) });
  expect(read).toMatchObject({ status: 'available', filings: [], notRead: 0, other: [{ code: 'A', date: '2026-12-01', filed: '2026-12-05' }, { code: 'F', date: null }] });
  if (read.status !== 'available') return;
  render(<InsiderFilingsPanel read={{ ...read, origin: 'sec', predictedAt: read.readAt } as InsiderFilingsRead} />);
  expect(screen.getByText('No purchases or sales in 90 days.')).toBeTruthy();
  expect(screen.getByText('Grant or award (A): 1,000 shares received').closest('details')).toBeTruthy();
  expect(screen.getByText('Withheld for tax or an exercise price (F): 300 shares given up')).toBeTruthy();
});

it('says how many filings the scan read before it kept these lines', () => {
  const read: InsiderFilingsRead = { status: 'available', origin: 'scan', predictedAt: '2026-12-12T02:00:00Z', notRead: 0, filings: [], other: [] };
  const { rerender } = render(<InsiderFilingsPanel read={{ ...read, otherNotKept: 1 }} />);
  expect(screen.getByText('Lyra did not check 1 filing for these.').closest('details')).toBeTruthy();
  rerender(<InsiderFilingsPanel read={read} />);
  expect(screen.queryByText(/did not check/)).toBeNull();
  // With or without a list, the page never lets an unread options table pass for no option grants.
  expect(screen.getByText('Lyra doesn’t read the options table, so option grants may be missing.').closest('details')).toBeTruthy();
});

it('has no such list when the filings hold only trades', async () => {
  const read = await readForm4FromSec('TEST', { nowMs: NOW, spacingMs: 0, fetchImpl: sec(form(tx('P', '5', 'A'))) });
  expect(read).not.toHaveProperty('other');
});
