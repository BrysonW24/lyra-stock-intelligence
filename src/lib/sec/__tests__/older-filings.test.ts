/** Reports past the end of SEC's recent list: read from the further files it names, joined whole or not at all. Made-up filings. */
import { beforeEach, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
}));

import type { Submissions } from '../client';
import { keptFilingIndex, readSecFilings } from '../filings-live';
import { SCANNED_NAMES } from '../names';
import { joinOlder, olderFiles } from '../older-filings';

beforeEach(() => store.clear());

const NOW = Date.parse('2026-12-13T00:00:00Z');
const SYMBOL = SCANNED_NAMES[0]![0];
const FILE = 'CIK0000000077-submissions-001.json';
type Row = [accession: number, form: string, filed: string, period: string];
const columns = (rows: Row[]) => ({
  accessionNumber: rows.map(([n]) => `0000000077-26-${String(n).padStart(6, '0')}`),
  form: rows.map((row) => row[1]),
  filingDate: rows.map((row) => row[2]),
  reportDate: rows.map((row) => row[3]),
  acceptanceDateTime: rows.map((row) => `${row[2]}T16:30:00.000Z`),
  primaryDocument: rows.map(([n]) => `r-${n}.htm`),
});
const id = (n: number) => `0000000077-26-${String(n).padStart(6, '0')}`;
const list = (files: unknown): Submissions => ({
  cik: '0000000077', tickers: [SYMBOL],
  filings: { recent: columns([[1, '10-Q', '2026-11-20', '2026-10-25'], [2, '10-Q/A', '2026-02-02', '2025-10-26'], [3, '4', '2026-02-01', '2026-01-30']]), files: files as unknown[] },
});
const OLDER = columns([[4, '10-Q', '2025-11-21', '2025-10-26'], [5, '10-K', '2025-03-14', '2025-01-26'], [6, '4', '2019-05-01', '2019-04-29']]);
const FILES = [
  { name: FILE, filingFrom: '2019-05-01', filingTo: '2026-01-31' },
  { name: 'CIK0000000077-submissions-002.json', filingFrom: '2001-01-01', filingTo: '2019-04-30' },
];

const read = async (answer: (url: string) => Response, files: unknown = FILES) => {
  const asked: string[] = [];
  await readSecFilings({ nowMs: NOW, spacingMs: 0, fetchImpl: (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    if (url.endsWith('company_tickers.json')) return Response.json({ 0: { cik_str: 77, ticker: SYMBOL } });
    return url.endsWith('/CIK0000000077.json') ? Response.json(list(files)) : answer(url);
  }) as typeof fetch });
  return { asked, index: await keptFilingIndex(SYMBOL) };
};

it('reads the one further file the three years need, and ties an amendment and a year-earlier report across the cut', async () => {
  const { asked, index } = await read(() => Response.json(OLDER));
  expect(asked.filter((url) => url.includes('-submissions-'))).toEqual([`https://data.sec.gov/submissions/${FILE}`]);
  expect(index!.filings.map(({ accession }) => accession)).toEqual([1, 2, 4, 5].map(id));
  expect(index!.filings[0]!.yearEarlier).toBe(id(4));
  expect(index!.filings[1]!.amends).toBe(id(4));
  expect(index!.filings[2]!.amendedBy).toEqual([id(2)]);
  expect(index!.reach! < '2024-01-01').toBe(true);
});

it.each([
  ['refused', () => new Response(null, { status: 429 })],
  ['not there', () => new Response(null, { status: 404 })],
  ['not a list of filings', () => Response.json({ message: 'no' })],
  ['cut short', () => Response.json({ ...OLDER, form: OLDER.form.slice(1) })],
])('keeps the recent list and its shorter reach when the further file is %s', async (_, answer) => {
  const { index } = await read(answer);
  expect(index!.filings.map(({ accession }) => accession)).toEqual([1, 2].map(id));
  expect(index!.reach).toBe('2026-02-02');
});

it('asks for no further file when the list names none, or none that is recent enough', async () => {
  expect((await read(() => Response.json(OLDER), [])).asked.some((url) => url.includes('-submissions-'))).toBe(false);
  store.clear();
  expect((await read(() => Response.json(OLDER), [FILES[1]])).asked.some((url) => url.includes('-submissions-'))).toBe(false);
});

it('never puts another company’s file, or anything but a file name, in the address', () => {
  for (const name of ['CIK0000000078-submissions-001.json', '../CIK0000000077-submissions-001.json', 'https://example.com/a.json', 7]) {
    expect(olderFiles(list([{ name, filingTo: '2026-01-31' }]), 77, '2023-10-20')).toBeNull();
  }
  expect(olderFiles(list([{ name: FILE, filingTo: 'soon' }]), 77, '2023-10-20')).toBeNull();
});

it('withholds a filing the two lists contradict each other about', async () => {
  const { index } = await read(() => Response.json({ ...OLDER, accessionNumber: [id(1), id(5), id(6)] }));
  expect(index!.filings.map(({ accession }) => accession)).not.toContain(id(1));
  expect(index!.reach).toBeNull();
});

it('joins without changing the list it was given', () => {
  const given = list(FILES);
  const before = structuredClone(given);
  expect(joinOlder(given, [OLDER])!.filings!.recent!.form).toHaveLength(6);
  expect(given).toEqual(before);
});
