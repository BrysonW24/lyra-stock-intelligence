// @vitest-environment jsdom
/** Company filings on its way, and one filing with a stored summary (explore-filings-v3.html, frames 3 and 1b). */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/filings',
  notFound: () => { throw new Error('not found'); },
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ tickers: [{ symbol: 'ADBE', category: 'software' }] }) }));
const reads = vi.hoisted(() => ({ summary: vi.fn(), kept: vi.fn() }));
vi.mock('@/lib/sec/filing-summaries', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filing-summaries')>()), readFilingSummary: reads.summary }));
vi.mock('@/lib/sec/filings-live', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filings-live')>()), keptFilingsOf: reads.kept }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: async () => ({ ADBE: { dates: ['2026-12-09', '2026-12-10', '2026-12-11'], closes: [90, 100, 103.1], lastDayFinished: true } }),
}));

import FilingLoading from '@/app/filings/[accession]/loading';
import FilingSummaryPage from '@/app/filings/[accession]/page';
import FilingsLoading from '@/app/filings/loading';

afterEach(cleanup);

const ACCESSION = '0000796343-26-000001';
const SUMMARY = {
  accession: ACCESSION, symbol: 'ADBE', form: '8-K', filed: '2026-12-10', edgarUrl: 'https://www.sec.gov/Archives/edgar/data/796343/000079634326000001/adbe.htm',
  lines: [{ text: 'Revenue rose on the year.', quote: 'Revenue was up from a year earlier.' }, { text: 'The outlook was raised.', quote: 'We are raising our targets.' }],
  writerModel: 'groq:a', judgeModel: 'groq:b', judgeIndependent: true, readAt: '2026-12-11T10:00:00Z', writtenAt: '2026-12-11T11:00:00Z',
};
const open = async () => {
  render(<>{await FilingSummaryPage({ params: Promise.resolve({ accession: ACCESSION }) })}</>);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

describe('one filing with a summary', () => {
  it('leads with what the price has done since, then its lines, each opening the passage it came from', async () => {
    reads.summary.mockResolvedValue(SUMMARY);
    reads.kept.mockResolvedValue({ readAt: SUMMARY.readAt, filings: [{ symbol: 'ADBE', form: '8-K', filed: '2026-12-10', covers: 'Current report: results of operations', url: SUMMARY.edgarUrl, readAt: SUMMARY.readAt }] });
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Results');
    expect(screen.getByText('ADBE · Adobe · Software')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Price' })).getByText('+3.1%')).toBeTruthy();
    const said = within(screen.getByRole('region', { name: 'What the filing says' }));
    expect(said.getByText(/^AI summary · \d+ min read$/)).toBeTruthy();
    expect(said.getAllByRole('listitem').map((line) => [line.querySelector('summary')?.textContent, line.querySelector('blockquote')?.textContent])).toEqual(
      SUMMARY.lines.map(({ text, quote }) => [text, `From the filing${quote}`]),
    );
    expect(screen.getByRole('link', { name: 'Open on SEC EDGAR' }).getAttribute('href')).toBe(SUMMARY.edgarUrl);
    // It does read this one, so the drawing's "Lyra does not read filings yet" is not said.
    expect(screen.queryByText(/does not read filings/)).toBeNull();
    expect(screen.getByText('Each line was checked against its passage by a second model.')).toBeTruthy();
  });

  it('is named by its form when the list of what it covers is not at hand', async () => {
    reads.summary.mockResolvedValue(SUMMARY);
    reads.kept.mockRejectedValue(new Error('no answer'));
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Current report');
  });
});

describe('on its way', () => {
  const blocks = (card: Element) => [...card.querySelectorAll('[data-skeleton]')].map((block) => parseInt((block as HTMLElement).style.height, 10));

  it('has the page and its shape: the count over its bar, the chips, then a day', () => {
    const { container } = render(<FilingsLoading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Company filings');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect([...container.querySelectorAll('[data-outline]')].map(blocks)).toEqual([[16, 40, 8, 20], [44], [20, 44, 20, 44, 20, 44, 20]]);
  });

  it("goes back to the list from one filing's own frame", () => {
    render(<FilingLoading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Filing');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/filings');
  });
});
