import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));

import type { Submissions } from '../client';
import { acceptedInstant, filingIndex, filingUrl, reachedIndex, yearEarlierReport } from '../filing-index';
import { keptFilingIndex, keptFilingsOf, keptRecentFilings, readSecFilings, recentFilings } from '../filings-live';
import { SCANNED_NAMES } from '../names';

/**
 * A made-up company with a year ending in late January, in the shape SEC's filing list answers with.
 * No reply here was fetched from SEC.
 */
const NOW = Date.parse('2026-12-13T00:00:00Z');
type Row = [form: string, filed: string, period: string, accepted: string, items?: string];
const list = (rows: Row[], cik = 77): Submissions => ({
  cik: String(cik).padStart(10, '0'),
  tickers: [SCANNED_NAMES[0]![0]],
  filings: {
    recent: {
      form: rows.map((row) => row[0]),
      filingDate: rows.map((row) => row[1]),
      reportDate: rows.map((row) => row[2]),
      acceptanceDateTime: rows.map((row) => row[3]),
      items: rows.map((row) => row[4] ?? ''),
      accessionNumber: rows.map((_, i) => `0000000077-26-${String(i + 1).padStart(6, '0')}`),
      primaryDocument: rows.map((_, i) => `report-${i + 1}.htm`),
    },
  },
});
const id = (n: number) => `0000000077-26-${String(n).padStart(6, '0')}`;

// Newest first, as SEC lists them.
const YEARS: Row[] = [
  ['8-K', '2026-11-19', '2026-11-19', '2026-11-19T16:20:00.000Z', '2.02,9.01'], // 1
  ['10-Q', '2026-11-20', '2026-10-25', '2026-11-20T16:31:00.000Z'], // 2: third quarter
  ['10-Q', '2026-08-28', '2026-07-26', '2026-08-28T16:30:00.000Z'], // 3: second quarter
  ['10-Q', '2026-05-29', '2026-04-26', '2026-05-29T16:30:00.000Z'], // 4: first quarter
  ['10-K', '2026-03-13', '2026-01-25', '2026-03-13T16:30:00.000Z'], // 5: the year
  ['8-K', '2026-02-10', '2026-02-10', '2026-02-10T08:00:00.000Z', '5.02'], // 6: not results
  ['10-Q', '2025-11-21', '2025-10-26', '2025-11-21T16:30:00.000Z'], // 7: third quarter, a year earlier
  ['10-Q', '2025-08-29', '2025-07-27', '2025-08-29T16:30:00.000Z'], // 8
  ['10-K', '2025-03-14', '2025-01-26', '2025-03-14T16:30:00.000Z'], // 9: the year before
  ['4', '2026-12-01', '2026-11-28', '2026-12-01T18:00:00.000Z'], // 10: not a report
];

beforeEach(() => store.clear());

describe('the report index', () => {
  it('keeps each report with its accession number, the period it covers and when SEC accepted it', () => {
    const index = filingIndex(list(YEARS), NOW);
    expect(index.map((filing) => filing.accession)).toEqual([2, 1, 3, 4, 5, 7, 8, 9].map(id));
    expect(index[0]).toMatchObject({ accession: id(2), form: '10-Q', filed: '2026-11-20', period: '2026-10-25', acceptedAt: '2026-11-20T16:31:00.000Z' });
    expect(filingUrl(77, index[0]!)).toBe('https://www.sec.gov/Archives/edgar/data/77/000000007726000002/report-2.htm');
  });

  it('ties a quarterly report to the quarter before and to the same quarter a year earlier', () => {
    const byId = new Map(filingIndex(list(YEARS), NOW).map((filing) => [filing.accession, filing]));
    expect(byId.get(id(2))).toMatchObject({ prior: id(3), yearEarlier: id(7) });
    expect(byId.get(id(3))).toMatchObject({ prior: id(4), yearEarlier: id(8) });
    // The quarter before a first quarter is closed by the annual report; no first quarter of the year before is listed.
    expect(byId.get(id(4))!.prior).toBe(id(5));
    expect(byId.get(id(4))).not.toHaveProperty('yearEarlier');
  });

  it('ties an annual report to the year before, and a results announcement to nothing', () => {
    const byId = new Map(filingIndex(list(YEARS), NOW).map((filing) => [filing.accession, filing]));
    expect(byId.get(id(5))!.prior).toBe(id(9));
    expect(byId.get(id(9))).not.toHaveProperty('prior');
    expect(byId.get(id(1))).not.toHaveProperty('prior');
  });

  it('makes no tie across a missing quarter', () => {
    const gap = YEARS.filter((_, i) => i !== 2); // the second quarter's report is gone; numbers shift by one after it
    const index = filingIndex(list(gap), NOW);
    const third = index.find((filing) => filing.period === '2026-10-25')!;
    expect(third).not.toHaveProperty('prior');
    expect(third.yearEarlier).toBe(index.find((filing) => filing.period === '2025-10-26')!.accession);
  });

  it('ties an amendment to the report it amends, and the report to its amendments in the order they came', () => {
    const index = filingIndex(list([
      ['10-K/A', '2026-06-02', '2026-01-25', '2026-06-02T09:00:00.000Z'], // 1
      ['10-K/A', '2026-04-20', '2026-01-25', '2026-04-20T09:00:00.000Z'], // 2
      ['10-K', '2026-03-13', '2026-01-25', '2026-03-13T16:30:00.000Z'], // 3
      ['10-K', '2025-03-14', '2025-01-26', '2025-03-14T16:30:00.000Z'], // 4
    ]), NOW);
    const byId = new Map(index.map((filing) => [filing.accession, filing]));
    expect(byId.get(id(1))!.amends).toBe(id(3));
    expect(byId.get(id(2))!.amends).toBe(id(3));
    expect(byId.get(id(3))).toMatchObject({ amendedBy: [id(2), id(1)], prior: id(4) });
    // An amendment is never anyone's period before.
    expect(byId.get(id(1))).not.toHaveProperty('prior');
  });

  it('ties nothing when two reports fit: an amendment with two originals, or two reports for one period', () => {
    const index = filingIndex(list([
      ['10-Q/A', '2026-12-01', '2026-10-25', '2026-12-01T09:00:00.000Z'], // 1
      ['10-Q', '2026-11-21', '2026-10-25', '2026-11-21T09:00:00.000Z'], // 2
      ['10-Q', '2026-11-20', '2026-10-25', '2026-11-20T16:31:00.000Z'], // 3
      ['10-Q', '2026-08-28', '2026-07-26', '2026-08-28T16:30:00.000Z'], // 4
      ['10-Q/A', '2026-08-01', '2026-04-26', '2026-08-01T09:00:00.000Z'], // 5: its original is not listed
    ]), NOW);
    for (const filing of index) {
      expect(filing).not.toHaveProperty('amends');
      expect(filing).not.toHaveProperty('prior');
      expect(filing).not.toHaveProperty('amendedBy');
    }
  });

  it('orders an evening filing by when SEC accepted it, not by the next day it is dated', () => {
    const index = filingIndex(list([
      ['8-K', '2026-11-20', '2026-11-19', '2026-11-19T17:45:00.000Z', '2.02'], // 1: accepted the evening before
      ['10-Q', '2026-11-20', '2026-10-25', '2026-11-20T06:05:00.000Z'], // 2
    ]), NOW);
    expect(index.map((filing) => filing.accession)).toEqual([id(2), id(1)]);
  });

  it('does not call an amendment later than its original when both carry one day and no time', () => {
    const index = filingIndex(list([
      ['10-K/A', '2026-03-13', '2026-01-25', ''],
      ['10-K', '2026-03-13', '2026-01-25', ''],
    ]), NOW);
    expect(index).toHaveLength(2);
    expect(index.every((filing) => filing.acceptedAt === null && !filing.amends && !filing.amendedBy)).toBe(true);
  });

  it('leaves out what cannot be believed: a date in the future, an accession written two ways, a period after the filing', () => {
    const rows: Row[] = [
      ['10-Q', '2027-02-01', '2026-10-25', '2027-02-01T09:00:00.000Z'], // 1: not filed yet
      ['10-Q', '2026-11-20', '2026-12-31', '2026-11-20T16:31:00.000Z'], // 2: a period after the filing
      ['10-K', '2026-03-13', '2026-01-25', '2026-03-13T16:30:00.000Z'], // 3
      ['10-K', '2021-03-13', '2021-01-25', '2021-03-13T16:30:00.000Z'], // 4: older than the index goes
    ];
    const twice = list(rows);
    const recent = twice.filings!.recent!;
    // SEC lists accession 3 a second time with another period.
    recent.form!.push('10-K');
    recent.filingDate!.push('2026-03-13');
    recent.reportDate!.push('2025-01-26');
    recent.acceptanceDateTime!.push('2026-03-13T16:30:00.000Z');
    recent.items!.push('');
    recent.accessionNumber!.push(id(3));
    recent.primaryDocument!.push('report-3.htm');
    const index = filingIndex(twice, NOW);
    expect(index.map((filing) => filing.accession)).toEqual([id(2)]);
    expect(index[0]!.period).toBeNull();
  });

  it('reads a list without periods or acceptance times, as an older reply, and ties nothing', () => {
    const old = list(YEARS);
    delete old.filings!.recent!.reportDate;
    delete old.filings!.recent!.acceptanceDateTime;
    const index = filingIndex(old, NOW);
    expect(index).toHaveLength(8);
    expect(index.every((filing) => filing.period === null && filing.acceptedAt === null && !filing.prior && !filing.yearEarlier)).toBe(true);
    expect(filingIndex({}, NOW)).toEqual([]);
  });
});

describe('how far back the index reached', () => {
  const whole = (rows: Row[]) => {
    const all = list(rows);
    all.filings!.files = [];
    return all;
  };
  /** SEC's list with older filings kept elsewhere: `recent` was cut at its oldest day. */
  const cut = (rows: Row[]) => {
    const some = list(rows);
    some.filings!.files = [{ name: 'CIK0000000077-submissions-001.json' }];
    return some;
  };
  // 1,150 days before the read is 20 October 2023; the index holds what was filed after it.
  const START = '2023-10-21';

  it('is the start of the index when SEC keeps nothing older, or its recent list goes back further', () => {
    expect(reachedIndex(whole(YEARS), NOW).reach).toBe(START);
    expect(reachedIndex(cut([...YEARS, ['4', '2022-01-05', '2022-01-04', '2022-01-05T18:00:00.000Z']]), NOW).reach).toBe(START);
  });

  it('is the day after the oldest filing when a company that files often has had its list cut', () => {
    expect(reachedIndex(cut([...YEARS.slice(0, 5), ['4', '2026-02-01', '2026-01-30', '2026-02-01T18:00:00.000Z']]), NOW).reach).toBe('2026-02-02');
    // A reply that does not say whether older filings exist is treated as cut.
    expect(reachedIndex(list(YEARS), NOW).reach).toBe('2025-03-15');
  });

  it('is not known when a report could not be read, and stops where the index itself was cut', () => {
    const unread = whole(YEARS);
    unread.filings!.recent!.primaryDocument![2] = '';
    expect(reachedIndex(unread, NOW).reach).toBeNull();
    expect(reachedIndex(whole([...YEARS, ['10-Q', '2027-02-01', '2026-10-25', '2027-02-01T09:00:00.000Z']]), NOW).reach).toBeNull();
    expect(reachedIndex({}, NOW).reach).toBeNull();

    const results = Array.from({ length: 60 }, (_, i): Row => {
      const day = new Date(NOW - (i + 1) * 7 * 86_400_000).toISOString().slice(0, 10);
      return ['8-K', day, day, `${day}T16:00:00.000Z`, '2.02'];
    });
    const { filings, reach } = reachedIndex(whole(results), NOW);
    expect(filings).toHaveLength(48);
    expect(reach! > filings.at(-1)!.filed).toBe(true);
  });

  it('says a year-earlier report is none only when the index reached back past that quarter', () => {
    const third = id(2);
    expect(yearEarlierReport(reachedIndex(whole(YEARS), NOW), third)).toMatchObject({ state: 'filed', filing: { accession: id(7) } });

    // The year before is simply not listed: a new listing, or a list cut short.
    const thisYear = YEARS.slice(0, 5);
    expect(yearEarlierReport(reachedIndex(whole(thisYear), NOW), third)).toEqual({ state: 'none' });
    expect(yearEarlierReport(reachedIndex(cut(thisYear), NOW), third)).toEqual({ state: 'unknown' });
    // An index kept before its reach was worked out.
    expect(yearEarlierReport({ filings: filingIndex(whole(thisYear), NOW) }, third)).toEqual({ state: 'unknown' });
  });

  it('does not say none when something was filed for that quarter but could not be tied', () => {
    const amendmentOnly: Row[] = [YEARS[1]!, ['10-Q/A', '2025-12-20', '2025-10-26', '2025-12-20T09:00:00.000Z']];
    expect(yearEarlierReport(reachedIndex(whole(amendmentOnly), NOW), id(1))).toEqual({ state: 'unknown' });
    const noPeriod: Row[] = [YEARS[1]!, ['10-Q', '2025-11-21', '', '2025-11-21T16:30:00.000Z']];
    expect(yearEarlierReport(reachedIndex(whole(noPeriod), NOW), id(1))).toEqual({ state: 'unknown' });
    expect(yearEarlierReport(reachedIndex(whole(YEARS), NOW), 'not listed')).toEqual({ state: 'unknown' });
  });
});

describe('the filings list', () => {
  it('gives equal acceptance times a stable display order without changing either SEC link', async () => {
    const readAt = new Date(NOW).toISOString();
    const symbol = SCANNED_NAMES[0]![0];
    const report: Row = ['10-Q', '2026-12-08', '2026-09-30', '2026-12-08T13:00:00Z'];
    for (const order of [[1, 1, 2], [2, 1, 1]]) {
      const reports = list([report, report, report]);
      const recent = reports.filings!.recent!;
      recent.accessionNumber = order.map(id);
      recent.primaryDocument = order.map((n) => `report-${n}.htm`);
      const rows = recentFilings(symbol, 77, reports, NOW, readAt);
      const indexed = filingIndex(reports, NOW);
      expect(indexed.map((f) => f.accession)).toEqual([id(2), id(1)]);
      expect(rows.map((r) => r.url)).toEqual(indexed.map((f) => filingUrl(77, f)));
      const saved = [...rows].reverse();
      store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([ticker]) =>
        [ticker, { readAt, filings: ticker === symbol ? [...saved, saved[0]!] : [] }])));
      const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: async () => new Response(null, { status: 429 }) });
      expect(board.rows.map((r) => r.url)).toEqual(rows.map((r) => r.url));
      expect((await keptFilingsOf(symbol, NOW))?.filings).toEqual(rows);
      expect((await keptRecentFilings(NOW))?.rows).toEqual(rows);
    }
  });

  it('requires a strictly later instant to link an amendment on the same filing day', () => {
    const reports = (time: string) => filingIndex(list([
      ['10-Q', '2026-12-08', '2026-09-30', '2026-12-08T13:00:00Z'],
      ['10-Q/A', '2026-12-08', '2026-09-30', time],
    ]), NOW);
    const tied = reports('2026-12-08T18:30:00.000+05:30');
    expect(tied.map((f) => f.accession)).toEqual([id(2), id(1)]);
    expect(tied.every((f) => !f.amends && !f.amendedBy)).toBe(true);
    expect(tied[0]?.acceptedAt).toBe('2026-12-08T18:30:00.000+05:30');
    const later = reports('2026-12-08T09:00:00-05:00');
    expect(later[0]?.amends).toBe(id(1));
    expect(later[1]?.amendedBy).toEqual([id(2)]);
  });

  it('treats an impossible clock as missing and preserves the filing day across offsets', () => {
    const readAt = new Date(NOW).toISOString();
    const invalid = ['2026-12-09T24:00:00Z', '2026-11-31T18:00:00Z', '2026-12-09T12:00:00+02:60', '2026-12-09T00:30:00Zextra'];
    const offset = '2026-11-14T00:30:00.123+11:00';
    const reports = list([
      ...invalid.map((time): Row => ['10-Q', '2026-12-09', '2026-09-30', time]),
      ['10-Q', '2026-11-14', '2026-09-30', offset],
      ['10-Q', '2026-11-13', '2026-09-30', '2026-11-13T23:30:00-05:00'],
      ['10-Q', '2026-11-31', '2026-09-30', ''],
    ]);
    const rows = recentFilings('ZZ', 77, reports, NOW, readAt);
    expect(rows.map((row) => row.accession)).toEqual([1, 2, 3, 4, 5].map(id));
    expect(rows.slice(0, 4).every((row) => !('acceptedAt' in row))).toBe(true);
    expect(rows[4]).toMatchObject({ filed: '2026-11-14', acceptedAt: offset });
    expect(filingIndex(reports, NOW).find((row) => row.accession === id(1))?.acceptedAt).toBeNull();
  });

  it('checks old cached clocks in all recent readers without discarding the source row', async () => {
    const readAt = new Date(NOW).toISOString();
    const symbol = SCANNED_NAMES[0]![0];
    const [row] = recentFilings(symbol, 77, list([['10-Q', '2026-12-09', '2026-09-30', '']]), NOW, readAt);
    const bad = '2026-12-09T25:30:00Z';
    const filings = [{ ...row, acceptedAt: bad }, { ...row, filed: '2026-12-15' }];
    store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([ticker]) =>
      [ticker, { readAt, filings: ticker === symbol ? filings : [] }])));
    store.set(`sec:filing-index:v1:${symbol}`, { readAt, cik: 77, filings: [{ ...row, acceptedAt: bad }] });
    const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: async () => new Response(null, { status: 429 }) });
    expect(board.rows).toEqual([{ ...row, name: SCANNED_NAMES[0]![1] }]);
    expect((await keptRecentFilings(NOW))?.rows).toEqual([row]);
    expect((await keptFilingsOf(symbol, NOW))?.filings).toEqual([row]);
    expect(await keptFilingIndex(symbol)).toBeNull();
  });

  it('keeps the original and its source while rejecting impossible and far-future filing or acceptance days', () => {
    const reports = list([
      ['10-Q/A', '2026-12-09', '2026-10-25', '2026-12-09T11:00:00Z'],
      YEARS[1]!,
      ['10-Q', '2026-11-31', '2026-10-25', ''],
      ['10-K', '2026-12-15', '2026-10-25', ''],
      ['10-Q', '2026-12-10', '2026-10-25', '2026-12-15T10:00:00Z'],
      ['8-K', '2026-12-14', '2026-12-13', '2026-12-13T17:50:00Z', '2.02'],
    ]);
    const rows = recentFilings('ZZ', 77, reports, NOW, new Date(NOW).toISOString());
    expect(rows.map((row) => row.accession)).toEqual([id(6), id(2)]);
    expect(rows[1]?.url).toBe('https://www.sec.gov/Archives/edgar/data/77/000000007726000002/report-2.htm');
    expect(filingIndex(reports, NOW).find((row) => row.accession === id(1))?.amends).toBe(id(2));
  });

  it('rechecks dates on older cache entries for the board and both saved readers', async () => {
    const readAt = new Date(NOW).toISOString();
    const symbol = SCANNED_NAMES[0]![0];
    const [valid] = recentFilings(symbol, 77, list([YEARS[1]!]), NOW, readAt);
    const filings = [valid, { ...valid, filed: '2026-12-15' }, { ...valid, acceptedAt: '2026-12-15T10:00:00Z' }];
    store.set('sec:filings:v1', Object.fromEntries(SCANNED_NAMES.map(([ticker]) =>
      [ticker, { readAt, filings: ticker === symbol ? filings : [] }])));
    const board = await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: async () => new Response(null, { status: 429 }) });
    expect(board.total).toBe(1);
    expect((await keptRecentFilings(NOW))?.rows).toEqual([valid]);
    expect((await keptFilingsOf(symbol, NOW))?.filings).toEqual([valid]);
  });

  it('gives each row its accession number, period and acceptance time', () => {
    const [row] = recentFilings('ZZ', 77, list(YEARS), NOW, '2026-12-13T00:00:00Z');
    expect(row).toMatchObject({ form: '10-Q', accession: id(2), period: '2026-10-25', acceptedAt: '2026-11-20T16:31:00.000Z' });
  });
});

describe('keeping the index', () => {
  const [FIRST, SECOND] = SCANNED_NAMES.map(([symbol]) => symbol) as [string, string];
  const sec = (answer: (url: string) => unknown) =>
    vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
      Response.json(String(url).endsWith('company_tickers.json') ? { 0: { cik_str: 77, ticker: FIRST }, 1: { cik_str: 88, ticker: SECOND } } : answer(String(url))));

  it('is filled by the one read of each company the filings list already makes, and read back without asking SEC', async () => {
    // FIRST's list is its own; SECOND's comes back as another company's.
    const fetchImpl = sec(() => list(YEARS));
    await readSecFilings({ nowMs: NOW, fetchImpl, spacingMs: 0 });
    const asked = fetchImpl.mock.calls.length;
    expect(fetchImpl.mock.calls.filter(([url]) => /CIK0*77\.json/.test(String(url)))).toHaveLength(1);

    const kept = await keptFilingIndex(FIRST.toLowerCase());
    expect(kept).toMatchObject({ cik: 77, readAt: new Date(NOW).toISOString() });
    expect(kept!.filings).toHaveLength(8);
    expect(kept!.reach).toBe('2025-03-15');
    expect(await keptFilingIndex(SECOND)).toMatchObject({ cik: 88, filings: [], reach: null });
    expect(await keptFilingIndex('NOT-SCANNED')).toBeNull();
    expect(fetchImpl.mock.calls).toHaveLength(asked);
  });

  it('is null for a company whose list has not been read, and the filings list is kept under the key it always had and the ticker map under its new one', async () => {
    expect(await keptFilingIndex(FIRST)).toBeNull();
    await readSecFilings({ nowMs: NOW, fetchImpl: sec(() => list(YEARS)), spacingMs: 0 });
    expect(store.has('sec:filings:v1')).toBe(true);
    expect([...store.keys()].filter((key) => key.startsWith('sec:tickers'))).toEqual(['sec:tickers:all:v2']);
  });
});

describe('the moment SEC accepted a filing', () => {
  const at = (acceptedAt: string | null, filed = '2026-11-12') => acceptedInstant({ filed, acceptedAt });

  it('is known when it fits the filing day: the same day up to 5:30pm New York, a later one after it', () => {
    for (const time of ['2026-11-12T11:01:32.000Z', '2026-11-12T22:30:00.000Z', '2026-11-12T16:30:33-05:00']) expect(at(time)).toBe(time);
    expect(at('2026-11-11T22:31:00.000Z')).toBe('2026-11-11T22:31:00.000Z'); // 5:31pm the evening before.
    expect(at('2026-07-14T21:30:00.000Z', '2026-07-14')).toBe('2026-07-14T21:30:00.000Z'); // 5:30pm in summer time.
    expect(at('2026-11-13T23:00:00.000Z', '2026-11-16')).toBe('2026-11-13T23:00:00.000Z'); // Friday evening, dated Monday.
  });

  it('is not known without a time or a zone, or when it does not fit the filing day', () => {
    for (const time of [null, '', '2026-11-12', '2026-11-12T16:30:33', '2026-02-30T16:30:33Z']) expect(at(time)).toBeNull();
    expect(at('2026-11-12T22:31:00.000Z')).toBeNull(); // After 5:30pm, yet dated the same day.
    expect(at('2026-11-11T15:00:00.000Z')).toBeNull(); // In the morning, yet dated a day later.
    expect(at('2026-11-13T15:00:00.000Z')).toBeNull(); // Dated before it was accepted.
  });
});
