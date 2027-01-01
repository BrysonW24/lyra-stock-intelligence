/** New 8-Ks of the theme companies outside the daily scan: asked for once a day, kept, and never guessed. */
import { beforeEach, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({ store: new Map<string, unknown>() }));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => structuredClone(store.get(key) ?? null),
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));

import { SCANNED_NAMES } from '@/lib/sec/names';
import { keptThemeFilings, readThemeFilings } from '@/lib/sec/theme-filings-live';

const NOW = Date.parse('2026-12-31T00:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SCANNED = SCANNED_NAMES[0]![0];
const NUMBERS: Record<string, number> = { ZZA: 101, ZZB: 102, ZZC: 103 };

/** A company's list as SEC sends it: columns, newest first. */
const list = (cik: number, ticker: string, rows: [form: string, filed: string, items: string][]) => ({
  cik: String(cik).padStart(10, '0'),
  tickers: [ticker],
  filings: {
    recent: {
      accessionNumber: rows.map((_, index) => `${String(cik).padStart(10, '0')}-26-${String(index + 1).padStart(6, '0')}`),
      form: rows.map(([form]) => form),
      filingDate: rows.map(([, filed]) => filed),
      reportDate: rows.map(([, filed]) => filed),
      acceptanceDateTime: rows.map(([, filed]) => `${filed}T21:00:00.000Z`),
      primaryDocument: rows.map((_, index) => `doc${index + 1}.htm`),
      items: rows.map(([, , items]) => items),
      primaryDocDescription: rows.map(([form]) => form),
    },
    files: [],
  },
});

const LISTS: Record<number, unknown> = {
  101: list(101, 'ZZA', [['8-K', '2026-12-16', '1.02,9.01'], ['10-Q', '2026-12-10', ''], ['8-K', '2026-10-01', '2.01']]),
  102: list(102, 'ZZB', []),
  103: list(103, 'ZZC', [['8-K', '2026-12-20', '5.01']]),
};

/** SEC, answering from the lists above. `refuse` is the call from which it answers 429. */
function sec({ lists = LISTS, listed = Object.entries(NUMBERS), refuse = Infinity }: { lists?: Record<number, unknown>; listed?: [string, number][]; refuse?: number } = {}) {
  const asked: string[] = [];
  const fetchImpl = (async (input: string) => {
    asked.push(input);
    if (asked.length >= refuse) return new Response('', { status: 429 });
    if (input.endsWith('company_tickers.json')) return Response.json(Object.fromEntries(listed.map(([ticker, cik_str], index) => [index, { cik_str, ticker, title: ticker }])));
    const found = lists[Number(/CIK0*(\d+)/.exec(input)?.[1])];
    return found ? Response.json(found) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  return { asked, fetchImpl, lists: () => asked.filter((url) => url.includes('/submissions/')).length };
}
const read = (symbols: string[], from: ReturnType<typeof sec>, nowMs = NOW) => {
  // The shared SEC reader's own rest after a refusal is minutes long, and this store never lets a note go by itself.
  if (nowMs >= NOW + HOUR) store.delete('sec:refused:v1');
  return readThemeFilings(symbols, { fetchImpl: from.fetchImpl, spacingMs: 0, nowMs });
};

beforeEach(() => store.clear());

it('keeps the last 30 days of 8-Ks, and counts a company that filed none as read', async () => {
  await read(['ZZA', 'ZZB'], sec());
  const { kept, due } = await keptThemeFilings(['ZZA', 'ZZB'], NOW);
  expect(due).toBe(false);
  expect(kept).toMatchObject({ read: 2, readAt: '2026-12-31T00:00:00.000Z' });
  expect(kept!.filings.map(({ symbol, form, filed, covers }) => [symbol, form, filed, covers])).toEqual([['ZZA', '8-K', '2026-12-16', expect.stringContaining('agreement ended')]]);
  expect(kept!.filings[0]!.url).toMatch(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/101\//);
});

it('asks for each list once a day, and never for a company in the daily scan or one SEC cannot list', async () => {
  const first = sec();
  await read(['ZZA', SCANNED, '5801.T', 'AI.PA'], first);
  expect(first.lists()).toBe(1);
  const again = sec();
  await read(['ZZA', SCANNED, '5801.T', 'AI.PA'], again, NOW + DAY - 1);
  expect(again.asked).toEqual([]);
  await read(['ZZA'], again, NOW + DAY);
  expect(again.lists()).toBe(1);
  expect((await keptThemeFilings(['5801.T', 'AI.PA'], NOW)).due).toBe(false);
});

it('joins the scan’s own kept lists to these, dated by the one read longest ago', async () => {
  store.set('sec:filings:v1', { [SCANNED]: { readAt: '2026-12-29T02:00:00Z', filings: [{ symbol: SCANNED, form: '8-K', filed: '2026-12-15', covers: 'Current report: impairment', url: 'https://www.sec.gov/Archives/a.htm', readAt: '2026-12-29T02:00:00Z' }] } });
  await read(['ZZA'], sec());
  const { kept } = await keptThemeFilings([SCANNED, 'ZZA'], NOW);
  expect(kept).toMatchObject({ read: 2, readAt: '2026-12-29T02:00:00Z' });
  expect(kept!.filings.map(({ symbol }) => symbol).sort()).toEqual([SCANNED, 'ZZA'].sort());
});

it('does not count a ticker two companies share, a list about another company, or one that disputes itself', async () => {
  const disputed = list(102, 'ZZB', [['8-K', '2026-12-16', '1.02'], ['8-K', '2026-12-17', '2.01']]);
  disputed.filings.recent.accessionNumber = ['0000000102-26-000001', '0000000102-26-000001'];
  await read(['ZZA', 'ZZB', 'ZZC'], sec({
    listed: [['ZZA', 101], ['ZZA', 999], ['ZZB', 102], ['ZZC', 103]],
    lists: { ...LISTS, 102: disputed, 103: list(103, 'OTHER', [['8-K', '2026-12-20', '5.01']]) },
  }));
  expect(await keptThemeFilings(['ZZA', 'ZZB', 'ZZC'], NOW)).toEqual({ kept: null, due: false });
});

it('stops when SEC refuses, keeps what it had, and asks nothing more for an hour', async () => {
  const all = ['ZZA', 'ZZB', 'ZZC'];
  await read(all, sec({ refuse: 3 }));
  const { kept, due } = await keptThemeFilings(all, NOW);
  expect(kept?.read).toBe(1);
  expect(due).toBe(false);
  const later = sec();
  await read(all, later, NOW + HOUR - 1);
  expect(later.asked).toEqual([]);
  expect((await keptThemeFilings(all, NOW + HOUR)).due).toBe(true);
  await read(all, later, NOW + HOUR);
  expect(later.lists()).toBe(2);
  expect((await keptThemeFilings(all, NOW + HOUR)).kept?.read).toBe(3);
});

it('rests an hour when SEC does not give its list of tickers', async () => {
  await read(['ZZA'], sec({ refuse: 1 }));
  const again = sec();
  await read(['ZZA'], again, NOW + HOUR - 1);
  expect(again.asked).toEqual([]);
  await read(['ZZA'], again, NOW + HOUR);
  expect(again.lists()).toBe(1);
});

it('does not ask again within the hour for a list that failed, and still reads the others', async () => {
  const { 101: _missing, ...others } = LISTS;
  const first = sec({ lists: others });
  await read(['ZZA', 'ZZB'], first);
  expect(first.lists()).toBe(2);
  expect(await keptThemeFilings(['ZZA', 'ZZB'], NOW)).toMatchObject({ kept: { read: 1 }, due: false });
  const again = sec();
  await read(['ZZA', 'ZZB', 'ZZC'], again, NOW + HOUR - 1);
  expect(again.asked.filter((url) => url.includes('/submissions/'))).toEqual([expect.stringContaining('CIK0000000103')]);
  await read(['ZZA', 'ZZB'], again, NOW + HOUR);
  expect((await keptThemeFilings(['ZZA', 'ZZB'], NOW + HOUR)).kept?.read).toBe(2);
});

it('keeps yesterday’s list when today’s read fails, with its own day', async () => {
  await read(['ZZA'], sec(), NOW - 2 * DAY);
  await read(['ZZA'], sec({ lists: {} }));
  expect((await keptThemeFilings(['ZZA'], NOW)).kept).toMatchObject({ read: 1, readAt: '2026-12-29T00:00:00.000Z' });
});

it('drops an 8-K once it is 30 days old, though its list was kept', async () => {
  await read(['ZZA'], sec(), Date.parse('2027-01-14T00:00:00Z'));
  expect((await keptThemeFilings(['ZZA'], Date.parse('2027-01-14T00:00:00Z'))).kept!.filings).toHaveLength(1);
  expect((await keptThemeFilings(['ZZA'], Date.parse('2027-01-15T12:00:00Z'))).kept!.filings).toEqual([]);
});
