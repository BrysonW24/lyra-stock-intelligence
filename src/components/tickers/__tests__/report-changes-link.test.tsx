// @vitest-environment jsdom
/** The way from a stock page to what changed in the company's newest report. The filings are made up. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ asked: vi.fn(), answer: vi.fn(), rows: vi.fn(), late: vi.fn(), note: vi.fn() }));
vi.mock('@supabase/supabase-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@supabase/supabase-js')>()),
  createClient: () => ({
    from: (table: string) => {
      const steps: unknown[][] = [];
      const query: Record<string, unknown> = {};
      for (const step of ['select', 'in', 'eq', 'order']) query[step] = (...args: unknown[]) => { steps.push([step, ...args]); return query; };
      query.limit = (count: number) => { mocks.asked(table, [...steps, ['limit', count]]); return mocks.answer(); };
      return query;
    },
  }),
}));
vi.mock('@/lib/env', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/env')>();
  return { ...real, env: { ...real.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-only' } };
});
vi.mock('@/components/tickers/read-new', () => ({ readNewRows: mocks.rows, readRowsWithResults: mocks.rows, resultsMayCome: mocks.late, readFiledNote: mocks.note }));
vi.mock('@/components/tickers/read-events', () => ({ readEvents: async () => null, eventsNow: async () => null }));
vi.mock('@/components/tickers/read-doing', () => ({ readDoing: async () => null, dotsFor: () => ({ rows: {} }) }));

import { WhatIsNew } from '@/components/tickers/WhatIsNew';
import type { NewItem } from '@/components/tickers/what-is-new';

const ITEM = { id: 'a-buy', kind: 'insider', title: 'An officer bought shares', meta: 'Insider · 10 Dec', href: 'https://www.sec.gov/Archives/edgar/data/1/form4.xml' } as unknown as NewItem;
const QUARTER = { accession: '0000000077-26-000002', form: '10-Q', filed: '2026-11-20' };
const YEAR = { accession: '0000000077-26-000001', form: '10-K', filed: '2026-02-04' };
const LINK = /What changed in its/;
const FAILED = 'Lyra could not check this just now.';
const draw = async (symbol = 'NVDA') => render(await WhatIsNew({ symbol }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows.mockResolvedValue([ITEM]);
  mocks.late.mockResolvedValue(false);
  mocks.note.mockResolvedValue(null);
  mocks.answer.mockResolvedValue({ data: [QUARTER], error: null });
});
afterEach(cleanup);

it('opens what changed in the newest report, under the dated rows, with its source and day', async () => {
  await draw();
  const rows = within(screen.getByTestId('ticker-what-is-new')).getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  const link = within(rows[1]!).getByRole('link', { name: LINK });
  expect(link.getAttribute('href')).toBe(`/filings/${QUARTER.accession}/changes`);
  expect(link.getAttribute('target')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(link.textContent).toBe('What changed in its quarterly reportSEC filing, 20 Nov 2026 · against the same quarter last year');
});

it('asks for the newest compared report of this one company, and nothing else', async () => {
  await draw();
  expect(mocks.asked.mock.calls).toEqual([['filing_comparisons', [
    ['select', 'accession,form,filed'], ['in', 'symbol', ['NVDA']], ['eq', 'state', 'compared'],
    ['order', 'filed', { ascending: false }], ['order', 'accession', { ascending: false }], ['limit', 1],
  ]]]);
});

it('finds the one report two share classes file, whichever ticker it is kept under', async () => {
  await draw('GOOG');
  expect(mocks.asked.mock.calls[0]![1]).toContainEqual(['in', 'symbol', ['GOOGL', 'GOOG']]);
});

it('shows by itself when nothing else is new, and names a yearly report as one', async () => {
  mocks.rows.mockResolvedValue([]);
  mocks.answer.mockResolvedValue({ data: [YEAR], error: null });
  await draw();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('link', { name: LINK }).textContent).toBe('What changed in its yearly reportSEC filing, 4 Feb 2026 · against last year’s report');
});

it.each([
  ['the company has none', { data: [], error: null }],
  ['there is no table yet', { data: null, error: { code: 'PGRST205', message: 'no table' } }],
])('has no row, and says nothing failed, when %s', async (_, answer) => {
  mocks.answer.mockResolvedValue(answer);
  await draw();
  expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it.each([
  ['an error', () => mocks.answer.mockResolvedValue({ data: null, error: { code: '500', message: 'no answer' } })],
  ['no answer', () => mocks.answer.mockRejectedValue(new Error('no answer'))],
  ['a row it cannot use', () => mocks.answer.mockResolvedValue({ data: [{ ...QUARTER, accession: '../77' }], error: null })],
])('says it could not check when the read gives %s, and keeps the other rows', async (_, fail) => {
  fail();
  await draw();
  expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  expect(screen.getByText(FAILED)).toBeTruthy();
  expect(screen.getByText('An officer bought shares')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('says it could not check when nothing else is new, and opens nothing', async () => {
  mocks.rows.mockResolvedValue([]);
  mocks.answer.mockRejectedValue(new Error('no answer'));
  await draw();
  const rows = within(screen.getByTestId('ticker-what-is-new')).getAllByRole('listitem');
  expect(rows.map((row) => row.textContent)).toEqual([`What changed in its reports${FAILED}`]);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});

it('leaves the card out when nothing is new and the company has no compared report', async () => {
  mocks.rows.mockResolvedValue([]);
  mocks.answer.mockResolvedValue({ data: [], error: null });
  await draw();
  expect(screen.queryByTestId('ticker-what-is-new')).toBeNull();
});

it('asks nothing for a name Lyra does not scan', async () => {
  await draw('NWR');
  expect(mocks.asked).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: LINK })).toBeNull();
});
