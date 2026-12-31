// @vitest-environment jsdom
/** One filing's page: a summary that could not be read, one that does not exist, and a report amended since. Made-up filings. */
import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/filings',
  notFound: () => { throw new Error('not found'); },
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ tickers: [] }) }));
const reads = vi.hoisted(() => ({ summary: vi.fn(), index: vi.fn() }));
vi.mock('@/lib/sec/filing-summaries', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filing-summaries')>()), readFilingSummary: reads.summary }));
vi.mock('@/lib/sec/filings-live', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filings-live')>()), keptFilingsOf: async () => null, keptFilingIndex: reads.index }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import FilingSummaryPage from '@/app/filings/[accession]/page';

afterEach(cleanup);

const ACCESSION = '0000000077-26-000001';
const LATER = '0000000077-26-000002';
const SUMMARY = {
  accession: ACCESSION, symbol: 'ADBE', form: '10-Q', filed: '2026-12-01', edgarUrl: 'https://www.sec.gov/Archives/edgar/data/77/000000007726000001/q.htm',
  lines: [{ text: 'Sales rose.', quote: 'Sales were up from a year earlier.' }, { text: 'Costs fell.', quote: 'Costs were down from a year earlier.' }],
  writerModel: 'groq:a', judgeModel: 'groq:b', judgeIndependent: true, readAt: '2026-12-02T10:00:00Z', writtenAt: '2026-12-02T11:00:00Z',
};
const report = { accession: ACCESSION, form: '10-Q', filed: '2026-12-01', period: '2026-10-31', acceptedAt: null, doc: 'q.htm' };
const amendment = { ...report, accession: LATER, form: '10-Q/A', filed: '2026-12-09', doc: 'a.htm', amends: ACCESSION };
const open = async () => {
  render(<>{await FilingSummaryPage({ params: Promise.resolve({ accession: ACCESSION }) })}</>);
  await act(async () => { await Promise.resolve(); });
};

it('says it could not check when the summary was not read, and not that there is none', async () => {
  reads.summary.mockResolvedValue('unread');
  await open();
  expect(screen.getByRole('alert').textContent).toContain('Lyra could not check for a summary.');
  expect(screen.queryByText(/has not summarised/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Find it on SEC EDGAR' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('says there is none when there is none', async () => {
  reads.summary.mockResolvedValue(null);
  await open();
  expect(screen.getByText(/has not summarised this filing/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says when the report was amended, that the summary is of the first version, and links the amendment', async () => {
  reads.summary.mockResolvedValue(SUMMARY);
  reads.index.mockResolvedValue({ readAt: SUMMARY.readAt, cik: 77, filings: [amendment, { ...report, amendedBy: [LATER] }] });
  await open();
  expect(screen.getByText(/Amended on 9 Dec 2026/)).toBeTruthy();
  expect(screen.getByText(/This summary is of the first version/)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Open the 10-Q\/A on SEC EDGAR/ }).getAttribute('href')).toBe('https://www.sec.gov/Archives/edgar/data/77/000000007726000002/a.htm');
});

it('says nothing of an amendment when none is tied to it', async () => {
  reads.summary.mockResolvedValue(SUMMARY);
  reads.index.mockResolvedValue({ readAt: SUMMARY.readAt, cik: 77, filings: [report] });
  await open();
  expect(screen.queryByText(/Amended on/)).toBeNull();
});
