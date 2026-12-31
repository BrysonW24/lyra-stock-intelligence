// @vitest-environment jsdom
/** An amended filing is never a second trade, never listed as an original, and never passed over in silence. Made-up filings. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import { FilingsView } from '@/components/filings/FilingsView';
import { InsiderFilingsPanel } from '@/components/tickers/InsiderFilingsPanel';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { readSecFilings } from '@/lib/sec/filings-live';
import { readForm4FromSec } from '@/lib/sec/form4';
import { SCANNED_NAMES } from '@/lib/sec/names';

afterEach(cleanup);
beforeEach(() => store.clear());

const NOW = Date.parse('2026-12-13T00:00:00Z');
const FORM = `<ownershipDocument><nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate>
  <transactionCode>P</transactionCode><transactionShares>2</transactionShares><transactionPricePerShare>10</transactionPricePerShare>
  <transactionAcquiredDisposedCode>A</transactionAcquiredDisposedCode></nonDerivativeTransaction></ownershipDocument>`;

const sec = (ticker: string, rows: [form: string, filed: string][], documents: string[] = []) => (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.endsWith('company_tickers.json')) return Response.json({ 0: { ticker, cik_str: 77 } });
  if (url.includes('/submissions/')) {
    return Response.json({ cik: 77, tickers: [ticker], filings: { recent: {
      form: rows.map(([form]) => form), filingDate: rows.map(([, filed]) => filed),
      accessionNumber: rows.map((_, i) => `0000000077-26-00000${i + 1}`), primaryDocument: rows.map(() => 'own.xml'),
    } } });
  }
  documents.push(url);
  return new Response(FORM);
}) as typeof fetch;

it('lists a trade once and counts the amended form as unchecked, without reading it', async () => {
  const documents: string[] = [];
  const read = await readForm4FromSec('TEST', { nowMs: NOW, spacingMs: 0, fetchImpl: sec('TEST', [['4/A', '2026-12-05'], ['4', '2026-12-02']], documents) });
  expect(read).toMatchObject({ status: 'available', filingsInWindow: 2, notRead: 1, filings: [{ filed: '2026-12-02' }] });
  expect(documents).toHaveLength(1);
});

it('does not say there were no trades when the only form was an amended one', async () => {
  const read = await readForm4FromSec('TEST', { nowMs: NOW, spacingMs: 0, fetchImpl: sec('TEST', [['4/A', '2026-12-05'], ['4', '2026-06-02']]) });
  expect(read).toMatchObject({ status: 'available', filings: [], filingsInWindow: 1, notRead: 1 });
  if (read.status !== 'available') return;
  render(<InsiderFilingsPanel read={{ ...read, origin: 'sec', predictedAt: read.readAt } as InsiderFilingsRead} />);
  expect(screen.getByText('No purchases or sales in the filings checked.')).toBeTruthy();
  expect(screen.queryByText('No purchases or sales in 90 days.')).toBeNull();
});

it('names a company that filed an amendment in the last 30 days, and leaves the amendment out of the count', async () => {
  const [symbol, name] = SCANNED_NAMES[0]!;
  const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: sec(symbol, [['10-Q/A', '2026-12-05'], ['10-Q', '2026-11-20'], ['10-K/A', '2026-03-01'], ['4/A', '2026-12-06']]) });
  expect(board.rows.map(({ form }) => form)).toEqual(['10-Q']);
  expect(board.amended).toEqual([symbol]);
  render(<FilingsView live={board} />);
  fireEvent.click(screen.getByText('What’s included'));
  expect(screen.getByText(`Filed an amendment in the last 30 days: ${name} (${symbol}).`)).toBeTruthy();
});

it('stops naming it once the amendment is older than the window, though the list was read before', async () => {
  const [symbol] = SCANNED_NAMES[0]!;
  store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([each]) => [each, {
    readAt: '2026-12-12T23:00:00Z', filings: [], ...(each === symbol ? { amended: ['2026-11-13'] } : {}),
  }])));
  const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: async () => { throw new Error('nothing is due'); } });
  expect(board.amended).toBeUndefined();
});

describe('a trade that was later corrected', () => {
  const line = (code: string, shares: number, direction = 'A') => `<nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate>
    <transactionCode>${code}</transactionCode><transactionShares>${shares}</transactionShares><transactionPricePerShare>10</transactionPricePerShare>
    <transactionAcquiredDisposedCode>${direction}</transactionAcquiredDisposedCode></nonDerivativeTransaction>`;
  const form = (owner: number, lines: string) => `<ownershipDocument><rptOwnerCik>${owner}</rptOwnerCik>${lines}</ownershipDocument>`;
  /** The amended form is the newer of the two and is for the same day. `null` stands for a document SEC does not give. */
  const readBoth = async (original: string, amendment: string | null) => {
    const read = await readForm4FromSec('TEST', { nowMs: NOW, spacingMs: 0, fetchImpl: (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('company_tickers.json')) return Response.json({ 0: { ticker: 'TEST', cik_str: 77 } });
      if (url.includes('/submissions/')) return Response.json({ cik: 77, tickers: ['TEST'], filings: { recent: {
        form: ['4/A', '4'], filingDate: ['2026-12-05', '2026-12-02'], reportDate: ['2026-12-01', '2026-12-01'],
        accessionNumber: ['0000000077-26-000001', '0000000077-26-000002'], primaryDocument: ['fix.xml', 'own.xml'],
      } } });
      if (url.endsWith('/own.xml')) return new Response(original);
      return amendment === null ? new Response('', { status: 404 }) : new Response(amendment);
    }) as typeof fetch });
    if (read.status !== 'available') throw new Error(read.status);
    return { trades: read.filings.flatMap(({ transactions }) => transactions.map(({ side, shares }) => `${side} ${shares}`)), other: (read.other ?? []).map(({ code, shares }) => `${code} ${shares}`), notRead: read.notRead };
  };
  const nothing = { trades: [], other: [], notRead: 2 };

  it('does not show a sale that was corrected to an award', async () => {
    expect(await readBoth(form(1, line('S', 402, 'D')), form(1, line('A', 402)))).toEqual(nothing);
  });
  it('does not show an award at the share count that was corrected', async () => {
    expect(await readBoth(form(1, line('A', 900)), form(1, line('A', 800)))).toEqual(nothing);
  });
  it('holds the first form back when the amended one cannot be read', async () => {
    expect(await readBoth(form(1, line('P', 5)), null)).toEqual(nothing);
  });
  it('keeps a trade another insider corrected, one that is only repeated, and one beside a change to options', async () => {
    const kept = { trades: ['buy 5'], other: [], notRead: 1 };
    expect(await readBoth(form(1, line('P', 5)), form(2, line('P', 6)))).toEqual(kept);
    store.clear();
    expect(await readBoth(form(1, line('P', 5)), form(1, line('P', 5)))).toEqual(kept);
    store.clear();
    expect(await readBoth(form(1, line('P', 5)), form(1, '<derivativeTransaction></derivativeTransaction>'))).toEqual(kept);
  });
});
