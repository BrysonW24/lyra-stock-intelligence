// @vitest-environment jsdom
/** The way from Company filings to what changed in a report, with and without a summary. Made-up filings. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({ board: vi.fn(), summaries: vi.fn(), comparisons: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/filings',
  useSearchParams: () => new URLSearchParams(window.location.search),
  notFound: () => { throw new Error('not found'); },
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ tickers: [], signals: [], portfolio: [], watchlist: [], mode: 'demo' }) }));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => null }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));
vi.mock('@/lib/sec/filings-live', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filings-live')>()), readSecFilings: reads.board }));
vi.mock('@supabase/supabase-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@supabase/supabase-js')>()),
  createClient: () => ({
    from: (table: string) => ({
      select: () => ({
        in: (_column: string, group: string[]) => (table === 'filing_comparisons' ? { eq: (column: string, value: string) => reads.comparisons(group, column, value) } : reads.summaries(group)),
      }),
    }),
  }),
}));
vi.mock('@/lib/env', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/env')>();
  return { ...real, env: { ...real.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-only' } };
});

import FilingsPage from '@/app/filings/page';

const accession = (n: number) => `0000000077-26-00000${n}`;
const filing = (n: number, symbol: string, form: string, covers: string) => ({
  symbol, name: symbol, form, covers, filed: '2026-12-11', readAt: '2026-12-12T01:00:00Z', url: `https://www.sec.gov/Archives/edgar/data/77/${accession(n).replace(/-/g, '')}/r.htm`,
});
const ANNUAL = filing(1, 'AMAT', '10-K', 'Annual report');
const QUARTERLY = filing(2, 'NVDA', '10-Q', 'Quarterly report');
const NEWS = filing(3, 'ADBE', '8-K', 'Current report: new debt');
const found = (...numbers: number[]) => ({ data: numbers.map((n) => ({ accession: accession(n) })), error: null });
const laptop = (on: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const open = async () => {
  render(<>{await FilingsPage()}</>);
  await act(async () => { await Promise.resolve(); });
};
const row = (symbol: string) => screen.getByRole('link', { name: new RegExp(symbol) });

beforeEach(() => {
  laptop(false);
  window.history.replaceState(null, '', '/filings');
  reads.board.mockReset().mockResolvedValue({ rows: [ANNUAL, QUARTERLY, NEWS], read: 3, pending: 0, unavailable: false });
  reads.summaries.mockReset().mockResolvedValue(found());
  reads.comparisons.mockReset().mockResolvedValue(found());
});
afterEach(cleanup);

it('opens a report in Lyra when it has a comparison and no summary, and asks only about reports that were compared', async () => {
  reads.comparisons.mockResolvedValue(found(1));
  await open();
  expect(row('AMAT').getAttribute('href')).toBe(`/filings/${accession(1)}`);
  expect(row('AMAT').getAttribute('target')).toBeNull();
  expect(row('NVDA').getAttribute('href')).toBe(QUARTERLY.url);
  expect(row('NVDA').getAttribute('target')).toBe('_blank');
  expect(reads.comparisons.mock.calls).toEqual([[[accession(1), accession(2)], 'state', 'compared']]);
});

it.each([
  ['an error', () => reads.comparisons.mockResolvedValue({ data: null, error: { message: 'no answer' } })],
  ['no answer at all', () => reads.comparisons.mockRejectedValue(new Error('no answer'))],
])('keeps the SEC link, and the summaries, when the list of comparisons gives %s', async (_, fail) => {
  fail();
  reads.summaries.mockResolvedValue(found(3));
  await open();
  expect(row('AMAT').getAttribute('href')).toBe(ANNUAL.url);
  expect(row('AMAT').getAttribute('target')).toBe('_blank');
  expect(row('ADBE').getAttribute('href')).toBe(`/filings/${accession(3)}`);
});

it('offers what changed beside the list on a laptop, and only for the report that has it', async () => {
  laptop(true);
  reads.comparisons.mockResolvedValue(found(1));
  await open();
  fireEvent.click(screen.getByRole('button', { name: /AMAT/ }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('link', { name: 'See what changed' }).getAttribute('href')).toBe(`/filings/${accession(1)}/changes`);
  expect(screen.queryByRole('link', { name: 'Read the AI summary' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /NVDA/ }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByRole('link', { name: 'See what changed' })).toBeNull();
});

const FAILED = { data: null, error: { message: 'no answer' } };
const notice = () => screen.queryAllByRole('status').filter((element) => element.textContent?.includes('Lyra could not check for'));

it.each([
  ['the summaries', { summaries: FAILED }, 'Lyra could not check for summaries.'],
  ['the comparisons', { comparisons: FAILED }, 'Lyra could not check for what changed in reports.'],
  ['both', { summaries: FAILED, comparisons: FAILED }, 'Lyra could not check for summaries or what changed in reports.'],
])('says once, above the list, that %s could not be checked', async (_, replies: { summaries?: unknown; comparisons?: unknown }, words) => {
  if (replies.summaries) reads.summaries.mockResolvedValue(replies.summaries);
  if (replies.comparisons) reads.comparisons.mockResolvedValue(replies.comparisons);
  await open();
  expect(notice()).toHaveLength(1);
  expect(notice()[0]!.textContent).toContain(words);
  expect(notice()[0]!.compareDocumentPosition(row('AMAT')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
  expect(row('AMAT').getAttribute('href')).toBe(ANNUAL.url);
});

it('says nothing when both lists were read and hold none, or there is no table of comparisons yet', async () => {
  await open();
  expect(notice()).toHaveLength(0);
  cleanup();
  reads.comparisons.mockResolvedValue({ data: null, error: { code: 'PGRST205', message: 'no table' } });
  await open();
  expect(notice()).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
