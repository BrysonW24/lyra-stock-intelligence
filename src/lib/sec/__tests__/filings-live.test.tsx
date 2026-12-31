// @vitest-environment jsdom
/**
 * Row 524: /filings lists what the scanned companies actually filed with SEC, each opening the filing,
 * instead of an example set marked SAMPLE.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
// A company the scan has no price for asks for its public closes: none answer here.
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import { filingCovers, keptFilingIndex, keptFilingsOf, keptRecentFilings, readSecFilings, recentFilings, type LiveFiling } from '@/lib/sec/filings-live';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { FilingsView } from '@/components/filings/FilingsView';

afterEach(cleanup);
beforeEach(() => store.clear());

const NOW = Date.parse('2026-12-13T00:00:00Z');

const SUBMISSIONS = {
  cik: '0001045810',
  tickers: ['NVDA'],
  filings: {
    recent: {
      form: ['8-K', '4', '10-Q', '8-K', '10-K'],
      filingDate: ['2026-12-10', '2026-12-09', '2026-11-20', '2026-12-01', '2026-02-01'],
      accessionNumber: ['0001045810-26-000200', '0001045810-26-000199', '0001045810-26-000150', '0001045810-26-000180', '0001045810-26-000010'],
      primaryDocument: ['nvda-20261210.htm', 'xslF345X05/f4.xml', 'nvda-20261026.htm', 'nvda-20261201.htm', 'nvda-10k.htm'],
      items: ['2.02,9.01', '', '', '5.02', ''],
    },
  },
};

describe('what a filing covers', () => {
  it('counts only a matched list, including a genuinely empty one, and dates it independently of unmatched tickers', async () => {
    const readAt = '2026-12-12T02:00:00Z';
    const unresolved = {
      [SCANNED_NAMES[1]![0]]: { readAt: '2026-12-11T00:00:00Z', filings: [], unclear: true },
      [SCANNED_NAMES[2]![0]]: { readAt: '2026-12-10T00:00:00Z', filings: [], notListed: true },
    };
    store.set('sec:filings:v1', unresolved);
    expect(await keptRecentFilings(NOW)).toBeNull();
    store.set('sec:filings:v1', { ...unresolved, [SCANNED_NAMES[0]![0]]: { readAt, filings: [] } });
    expect(await keptRecentFilings(NOW)).toEqual({ rows: [], read: 1, of: SCANNED_NAMES.length, readAt });
  });

  it('names 8-K items in words and leaves the exhibit item out', () => {
    expect(filingCovers('8-K', '2.02,9.01')).toBe('Current report: results of operations');
    expect(filingCovers('8-K', '5.02,3.03')).toBe('Current report: director or officer change, item 3.03');
    expect(filingCovers('8-K', '1.05')).toBe('Current report: material cybersecurity incident');
    expect(filingCovers('10-Q', undefined)).toBe('Quarterly report');
  });

  it('counts a repeated accession once, keeps a second filing that day and does not pass off an amendment as an original', () => {
    const same = '0001045810-26-000210';
    const recent = {
      form: ['8-K', '8-K', '8-K', '8-K/A', '10-K/A', '10-Q/A'],
      filingDate: Array(6).fill('2026-12-10'),
      accessionNumber: [same, same, '0001045810-26-000211', '0001045810-26-000212', '0001045810-26-000213', '0001045810-26-000214'],
      primaryDocument: ['a.htm', 'a.htm', 'b.htm', 'amend.htm', 'year.htm', 'quarter.htm'],
    };
    const rows = recentFilings('NVDA', 1045810, { ...SUBMISSIONS, filings: { recent } }, NOW, '2026-12-13T00:00:00Z');
    expect(rows.map((row) => row.accession)).toEqual([same, '0001045810-26-000211']);
  });

  it('keeps 8-K, 10-Q and 10-K filings from the last 30 days, newest first, each linked to its document', () => {
    const rows = recentFilings('NVDA', 1045810, SUBMISSIONS, NOW, '2026-12-13T00:00:00Z');
    expect(rows.map((row) => `${row.form} ${row.filed}`)).toEqual(['8-K 2026-12-10', '8-K 2026-12-01', '10-Q 2026-11-20']);
    expect(rows[0]!.url).toBe('https://www.sec.gov/Archives/edgar/data/1045810/000104581026000200/nvda-20261210.htm');
  });
});

describe('reading the scanned names from SEC', () => {
  it.each([false, true])('withholds a conflicting accession in either order, preserving unrelated reports (reverse=%s)', async (reverse) => {
    const bad = '0001045810-26-000100';
    const good = '0001045810-26-000101';
    const dates = ['2026-12-04', '2026-12-07'];
    const recent = {
      form: ['10-Q', '10-Q', '8-K'], filingDate: [...(reverse ? dates.reverse() : dates), '2026-12-08'],
      accessionNumber: [bad, bad, good], primaryDocument: ['q.htm', 'q.htm', 'update.htm'],
    };
    const fetchImpl: typeof fetch = async (url) => String(url).endsWith('company_tickers.json')
      ? Response.json({ 0: { cik_str: 1045810, ticker: 'NVDA' } })
      : Response.json({ ...SUBMISSIONS, filings: { recent } });
    const board = await readSecFilings({ fetchImpl, nowMs: NOW, spacingMs: 0 });
    expect(board.rows.map((row) => row.accession)).toEqual([good]);
    expect(board.conflicting).toEqual(['NVDA']);
    expect(await keptRecentFilings(NOW)).toBeNull();
    expect(await keptFilingsOf('NVDA', NOW)).toBeNull();
    render(<FilingsView live={board} />);
    expect(screen.getByText(/conflicting SEC records for Nvidia \(NVDA\)/)).toBeTruthy();
  });

  it('checks conflicting documents and amendments before filtering rows', () => {
    const same = '0001045810-26-000100';
    for (const form of [['10-Q', '10-Q'], ['10-Q/A', '10-Q']]) {
      const recent = { form, filingDate: ['2026-12-04', '2026-12-04'], accessionNumber: [same, same], primaryDocument: ['a.htm', 'b.htm'] };
      expect(recentFilings('NVDA', 1045810, { filings: { recent } }, NOW, new Date(NOW).toISOString())).toEqual([]);
    }
  });

  it('reads each company index once and lists their filings', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('company_tickers.json')) return Response.json({ 0: { cik_str: 1045810, ticker: 'NVDA' } });
      if (url.includes('CIK0001045810')) return Response.json(SUBMISSIONS);
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const board = await readSecFilings({ nowMs: NOW, fetchImpl, spacingMs: 0, budgetMs: 10_000 });
    expect(board.unavailable).toBe(false);
    expect(board.pending).toBe(0);
    expect(board.rows.map((row) => row.symbol)).toEqual(['NVDA', 'NVDA', 'NVDA']);
    expect(calls.filter((url) => url.includes('/submissions/'))).toHaveLength(1);
  });

  it('says SEC could not be read when it refuses, rather than "no filings"', async () => {
    const refused = (async () => new Response('', { status: 429 })) as unknown as typeof fetch;
    const board = await readSecFilings({ nowMs: NOW, fetchImpl: refused, spacingMs: 0 });
    expect(board.unavailable).toBe(true);
    expect(board.rows).toEqual([]);
  });
});

describe('saved SEC accessions', () => {
  const readAt = new Date(NOW).toISOString();
  const report = {
    symbol: 'ADBE', form: '10-Q', filed: '2026-12-03', period: '2026-09-30', covers: 'Quarterly report', readAt,
    accession: '0000000077-26-000001', url: 'https://www.sec.gov/Archives/edgar/data/77/000000007726000001/q.htm',
  };
  const savedBoard = (filings: Omit<LiveFiling, 'name'>[]) => {
    // Every ticker was checked, so a pending or unmatched ticker cannot cause the partial state.
    store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([symbol]) =>
      [symbol, { readAt, filings: symbol === report.symbol ? filings : [] }])));
    return readSecFilings({ nowMs: NOW, fetchImpl: async () => { throw new Error('nothing is due'); } });
  };

  it('distinguishes a genuinely empty board from an older conflict identified only by the archive URL', async () => {
    const clear = await savedBoard([]);
    const { rerender } = render(<FilingsView live={clear} />);
    expect(screen.getByRole('heading', { name: 'No matching filings in the past 30 days' })).toBeTruthy();
    expect(screen.queryByText(/conflicting SEC records/)).toBeNull();

    const older = { ...report, accession: undefined, filed: '2026-08-03', period: '2026-06-30' };
    const disputed = await savedBoard([report, older, report]);
    expect(disputed).toMatchObject({ total: 0, pending: 0, conflicting: ['ADBE'], rows: [] });
    rerender(<FilingsView live={disputed} />);
    expect(screen.getByRole('heading', { name: 'No confirmed filings in the past 30 days' })).toBeTruthy();
    expect(screen.getByText(/conflicting SEC records for Adobe \(ADBE\)/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'No matching filings in the past 30 days' })).toBeNull();
  });

  it.each([false, true])('keeps the other accession once when a saved issuer disagrees (reverse=%s)', async (reverse) => {
    const other = { ...report, accession: '0000000077-26-000002', url: report.url.replace('000001/', '000002/') };
    const rows = [report, { ...report, symbol: 'AMD' }, other, { ...other, readAt: '2026-12-12T23:00:00Z' }];
    const board = await savedBoard(reverse ? rows.reverse() : rows);
    expect(board.conflicting).toEqual(['ADBE']);
    expect(board.rows.map(({ symbol, accession, url }) => [symbol, accession, url])).toEqual([['ADBE', other.accession, other.url]]);
    expect(await keptFilingsOf('ADBE', NOW)).toBeNull();
    expect(await keptRecentFilings(NOW)).toMatchObject({ rows: [], read: SCANNED_NAMES.length - 1 });
  });

  it('rebuilds saved amendment links without the disputed filing or a duplicate link', async () => {
    const original = { accession: report.accession, form: report.form, filed: report.filed, period: report.period, acceptedAt: null, doc: 'q.htm' };
    const amendment = { ...original, accession: '0000000077-26-000002', form: '10-Q/A', filed: '2026-12-06', doc: 'a.htm' };
    const separate = { ...amendment, accession: '0000000077-26-000003' };
    store.set('sec:filing-index:v1:ADBE', {
      cik: 77, readAt, reach: '2024-01-01',
      filings: [original, amendment, separate, { ...amendment, filed: '2026-12-07' }, { ...separate, amends: amendment.accession }],
    });
    const index = await keptFilingIndex('ADBE');
    expect(index?.reach).toBeNull();
    expect(index?.filings).toEqual([
      { ...separate, amends: original.accession },
      { ...original, amendedBy: [separate.accession] },
    ]);
  });
});

describe('the count between loads', () => {
  const KEY = 'sec:filings:v1';
  const filingOf = (symbol: string, form: string, filed: string, readAt: string) => ({
    symbol, form, filed, covers: form, readAt,
    url: `https://www.sec.gov/Archives/edgar/data/1/0000000001${filed.replaceAll('-', '')}/${symbol.toLowerCase()}.htm`,
  });

  it('counts only filings inside the 30 days at the time of the view, however long ago each company was read', async () => {
    // Read 11 hours before NOW, so still fresh: on 12 Dec at 1pm UTC, 13 Nov was inside the window. It is not now.
    const readAt = '2026-12-12T13:00:00.000Z';
    store.set(KEY, Object.fromEntries(SCANNED_NAMES.map(([symbol]) => [symbol, {
      readAt,
      filings: symbol === 'NVDA' ? [filingOf('NVDA', '8-K', '2026-12-10', readAt), filingOf('NVDA', '10-Q', '2026-11-13', readAt)] : [],
    }])));
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const board = await readSecFilings({ nowMs: NOW, fetchImpl, spacingMs: 0 });
    expect(calls).toEqual([]);
    expect(board.rows.map((row) => `${row.form} ${row.filed}`)).toEqual(['8-K 2026-12-10']);
    expect(board.total).toBe(1);
    expect(board.read).toBe(SCANNED_NAMES.length);
  });

  it('keeps a newer read that another server saved while this pass ran', async () => {
    const old = '2026-12-10T00:00:00.000Z';
    store.set(KEY, Object.fromEntries(SCANNED_NAMES.map(([symbol]) => [symbol, { readAt: old, filings: [] }])));
    const other = SCANNED_NAMES.find(([symbol]) => symbol !== 'NVDA')![0];
    const theirs = '2026-12-13T00:01:00.000Z';
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('company_tickers.json')) return Response.json({ 0: { cik_str: 1045810, ticker: 'NVDA' } });
      if (url.includes('CIK0001045810')) {
        // Meanwhile another server finished its own pass and saved a newer read of another company.
        const saved = store.get(KEY) as Record<string, unknown>;
        store.set(KEY, { ...structuredClone(saved), [other]: { readAt: theirs, filings: [filingOf(other, '8-K', '2026-12-12', theirs)] } });
        return Response.json(SUBMISSIONS);
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const board = await readSecFilings({ nowMs: NOW, fetchImpl, spacingMs: 0, budgetMs: 10_000 });
    const kept = store.get(KEY) as Record<string, { readAt: string }>;
    expect(kept[other]!.readAt).toBe(theirs);
    expect(kept.NVDA!.readAt).toBe(new Date(NOW).toISOString());
    expect(board.rows.filter((row) => row.symbol === other).map((row) => row.filed)).toEqual(['2026-12-12']);
    expect(board.total).toBe(4);
  });
});

describe('a month with more filings than the newest sixty', () => {
  it('keeps the rest after them, so the page can count every one by kind', async () => {
    const readAt = new Date(NOW).toISOString();
    const filings = Array.from({ length: 70 }, (_, i) => ({ symbol: 'NVDA', form: '8-K', filed: i < 65 ? '2026-12-10' : '2026-12-01', covers: 'Current report', url: `https://www.sec.gov/Archives/edgar/data/1045810/many-${i}.htm`, readAt }));
    store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([symbol]) => [symbol, { readAt, filings: symbol === 'NVDA' ? filings : [] }])));
    const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: async () => { throw new Error('nothing is due'); } });
    expect(board.rows).toHaveLength(60);
    expect(board.older?.map((row) => row.filed)).toEqual([...Array(5).fill('2026-12-10'), ...Array(5).fill('2026-12-01')]);
    expect(board.total).toBe(70);
  });
});

describe('the /filings screen with a live read', () => {
  it('shows real filings with a link to each, and no sample label', () => {
    render(
      <FilingsView
        live={{
          read: 1,
          pending: 0,
          unavailable: false,
          rows: [{ symbol: 'NVDA', name: 'NVIDIA', form: '8-K', filed: '2026-12-10', covers: 'Current report: results of operations', url: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000200/nvda-20261210.htm', readAt: '2026-12-13T00:00:00Z' }],
        }}
      />,
    );
    // The row is the link: with no summary stored it opens the filing where it was published, in a new tab.
    const row = screen.getByRole('link', { name: /Results/ });
    expect(row.getAttribute('href')).toBe('https://www.sec.gov/Archives/edgar/data/1045810/000104581026000200/nvda-20261210.htm');
    expect(row.getAttribute('target')).toBe('_blank');
    expect(screen.getByText(/exclude amendments such as 10-K\/A and 10-Q\/A/)).toBeTruthy();
    expect(within(row).getByText('NVDA')).toBeTruthy();
    expect(within(row).getByText('NVIDIA')).toBeTruthy();
    expect(within(row).getByText('8-K')).toBeTruthy();
    expect(document.querySelector('[data-label="sample"]')).toBeNull();
  });

  it('lists one Alphabet filing under GOOGL and GOOG without two rows sharing a key', () => {
    // GOOGL and GOOG are one company, so SEC's one filing reaches the screen under each ticker.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const url = 'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000100/goog-20261210.htm';
    const row = (symbol: string, name: string) => ({ symbol, name, form: '8-K', filed: '2026-12-10', covers: 'Current report: results of operations', url, readAt: '2026-12-13T00:00:00Z' });
    render(<FilingsView live={{ read: 2, pending: 0, unavailable: false, rows: [row('GOOGL', 'Alphabet Class A'), row('GOOG', 'Alphabet Class C')] }} />);
    expect(screen.getByRole('link', { name: /GOOGL.*Alphabet Class A/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /GOOG.*Alphabet Class C/ })).toBeTruthy();
    const repeated = errors.mock.calls.filter((call) => /same key/i.test(String(call[0])));
    errors.mockRestore();
    expect(repeated).toEqual([]);
  });

  it('says plainly when SEC could not be read', () => {
    render(<FilingsView live={{ read: 0, pending: 63, unavailable: true, rows: [] }} />);
    expect(screen.getByText('This page did not load.')).toBeTruthy();
    // No filing is linked: the only link is the source line's How it works.
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['How it works']);
  });
});

describe('the time of the read', () => {
  it('is the read of the company read longest ago, so every row is at least that fresh', async () => {
    store.set('sec:filings:v1', {
      NVDA: { readAt: '2026-12-12T20:00:00.000Z', filings: [] },
      AMD: { readAt: '2026-12-12T15:00:00.000Z', filings: [] },
    });
    const refused = (async () => new Response('', { status: 429 })) as unknown as typeof fetch;
    const board = await readSecFilings({ nowMs: NOW, fetchImpl: refused, spacingMs: 0 });
    expect(board.read).toBe(2);
    expect(board.readAt).toBe('2026-12-12T15:00:00.000Z');
  });
});
