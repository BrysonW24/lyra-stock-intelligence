// @vitest-environment jsdom
/** Two SEC reports compared, part by part (filing-compare-v3.html). Made-up filings and words. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/filings',
  useSearchParams: () => new URLSearchParams(window.location.search),
  notFound: () => { throw new Error('not found'); },
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ tickers: [] }) }));
const reads = vi.hoisted(() => ({ comparison: vi.fn(), summary: vi.fn() }));
vi.mock('@/lib/sec/filing-comparison', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filing-comparison')>()), readFilingComparison: reads.comparison }));
vi.mock('@/lib/sec/filing-summaries', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/sec/filing-summaries')>()), readFilingSummary: reads.summary }));

import FilingChangesPage from '@/app/filings/[accession]/changes/page';
import FilingSummaryPage from '@/app/filings/[accession]/page';
import { comparisonFromRow } from '@/lib/sec/filing-comparison';
import { COMPARISON_ROW } from '@/lib/sec/__tests__/comparison-row';

const params = Promise.resolve({ accession: COMPARISON_ROW.accession });
const open = async (row: object | 'unread' | null) => {
  reads.comparison.mockResolvedValue(row && row !== 'unread' ? comparisonFromRow(row) : row);
  render(<>{await FilingChangesPage({ params })}</>);
  await act(async () => { await Promise.resolve(); });
};

beforeEach(() => window.history.replaceState(null, '', '/filings'));
afterEach(cleanup);

it('counts the parts that changed, and never counts one it could not match', async () => {
  await open(COMPARISON_ROW);
  const card = within(screen.getByRole('region', { name: 'Each part' }));
  expect(card.getByText('2 of 4')).toBeTruthy();
  expect(card.getByText('parts changed. 1 is the same, 1 could not be matched.')).toBeTruthy();
  expect(card.getAllByRole('button').map((row) => row.textContent)).toEqual([
    'What could go wrong 16% new words', 'Legal cases Under 1% taken out', 'Market risks Same words', 'Checks on its accounts Not matched',
  ]);
  expect(screen.getByText('Tables of figures are not compared.')).toBeTruthy();
});

it('opens a part, marks the words that differ, and steps through its changes', async () => {
  await open(COMPARISON_ROW);
  fireEvent.click(screen.getByRole('button', { name: /What could go wrong/ }));
  expect(window.location.search).toBe('?row=1A');
  const both = () => within(screen.getByRole('region', { name: 'Then and now' }));
  expect(both().getByText('one supplier').tagName).toBe('DEL');
  expect(both().getByText('two suppliers').tagName).toBe('INS');
  expect(both().getByText('Filed 5 Feb 2025')).toBeTruthy();
  expect(screen.getByText('Lyra cannot tell if the risk did.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next change' }));
  expect(screen.getByText('Change 2 of 3')).toBeTruthy();
  expect(both().getByText('Not in this part')).toBeTruthy();
  expect(screen.getByText('Moved from Legal cases.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next change' }));
  expect(screen.getByText('Taken out of this part.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Next change' }) as HTMLButtonElement).disabled).toBe(true);
});

it('says nothing about what changed in a part it could not match', async () => {
  await open(COMPARISON_ROW);
  fireEvent.click(screen.getByRole('button', { name: /Checks on its accounts/ }));
  expect(screen.getByText('Lyra could not match this part')).toBeTruthy();
  expect(screen.getByText('Its heading was not found in the 2025 report.')).toBeTruthy();
  expect(screen.queryByText(/The words changed|New in this part|Taken out of/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Open the 2025 report' })).toBeTruthy();
});

it('says when no words changed', async () => {
  await open({ ...COMPARISON_ROW, form: '10-Q', sections: [{ ...COMPARISON_ROW.sections[2], part: 'I', item: '3' }] });
  expect(screen.getByText('No words changed')).toBeTruthy();
  expect(screen.getByText('1 of 1 parts matched')).toBeTruthy();
  expect(screen.getByText('Since the same quarter last year')).toBeTruthy();
});

it('says when a corrected report is the one compared', async () => {
  await open({ ...COMPARISON_ROW, corrected: [{ filed: '2026-03-12', parts: ['1A', '3', '7A', '9A'].map((item) => [null, item]) }] });
  expect(screen.getByText('A corrected report was filed on 12 Mar.')).toBeTruthy();
  expect(screen.getByText('This compares the corrected one.')).toBeTruthy();
  cleanup();
  await open({ ...COMPARISON_ROW, corrected: [{ filed: '2026-03-12', parts: [[null, '1A']] }] });
  expect(screen.getByText('The parts it holds are compared.')).toBeTruthy();
  expect(screen.queryByText('This compares the corrected one.')).toBeNull();
});

it('does not say that no words changed when a part could not be matched', async () => {
  const row = { ...COMPARISON_ROW, sections: [COMPARISON_ROW.sections[2], { ...COMPARISON_ROW.sections[3], state: 'ends_differ' }] };
  await open(row);
  expect(screen.queryByText('No words changed')).toBeNull();
  expect(screen.getByText('None of 1')).toBeTruthy();
  expect(screen.getByText('matched parts changed, and 1 could not be matched')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Checks on its accounts/ }));
  expect(screen.getByText('It stops at a different heading in each report.')).toBeTruthy();
  cleanup();
  reads.summary.mockResolvedValue(null);
  render(<>{await FilingSummaryPage({ params })}</>);
  expect(within(screen.getByRole('region', { name: 'Against last year’s report' })).getByText('None of 1')).toBeTruthy();
});

it('says when only punctuation or a symbol changed, and not that the words did', async () => {
  const changes = [{ kind: 'changed', before: [['Sales rose', false], [',', true], [' again.', false]], after: [['Sales rose', false], [';', true], [' again.', false]] }];
  await open({ ...COMPARISON_ROW, sections: [{ ...COMPARISON_ROW.sections[0], words: { before: 3, after: 3, removed: 0, added: 0 }, changes_total: 1, changes }] });
  fireEvent.click(screen.getByRole('button', { name: /What could go wrong Punctuation or symbols only/ }));
  expect(screen.getByText('Only punctuation or symbols changed.')).toBeTruthy();
  expect(screen.queryByText('The words changed.')).toBeNull();
});

it.each([
  ['no earlier report', { ...COMPARISON_ROW, state: 'no_earlier', earlier: null, sections: [] }, 'No earlier report to set it against'],
  ['one that did not load', { ...COMPARISON_ROW, state: 'not_loaded', reason: 'before', sections: [] }, 'The 2025 report did not load.'],
  ['two that could not be matched', { ...COMPARISON_ROW, state: 'withheld', reason: 'sections_not_found', sections: [] }, 'Lyra could not match these two reports.'],
  ['a comparison that was not read', 'unread' as const, 'What changed did not load.'],
  ['none at all', null, 'Lyra has not compared this report.'],
])('says so for %s', async (_, row, words) => {
  await open(row);
  expect(screen.getByText(words)).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Each part' })).toBeNull();
});

it('is counted on the report’s own page, with the way in', async () => {
  reads.summary.mockResolvedValue(null);
  reads.comparison.mockResolvedValue(comparisonFromRow(COMPARISON_ROW));
  render(<>{await FilingSummaryPage({ params })}</>);
  const card = within(screen.getByRole('region', { name: 'Against last year’s report' }));
  expect(card.getByText('2 of 4')).toBeTruthy();
  expect(card.getByRole('img').getAttribute('aria-label')).toBe('Two reports side by side: 2 of 4 parts changed, 1 not matched');
  expect(card.getByRole('link').getAttribute('href')).toBe(`/filings/${COMPARISON_ROW.accession}/changes`);
});

it('leads the page of a report with no summary, under its own name and with its own link', async () => {
  reads.summary.mockResolvedValue(null);
  reads.comparison.mockResolvedValue(comparisonFromRow(COMPARISON_ROW));
  render(<>{await FilingSummaryPage({ params })}</>);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Annual report');
  expect(screen.getByText('ADBE · Adobe')).toBeTruthy();
  const card = screen.getByRole('region', { name: 'Against last year’s report' });
  expect(card.compareDocumentPosition(screen.getByText('Lyra has not summarised this filing.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open on SEC EDGAR' }).getAttribute('href')).toBe(COMPARISON_ROW.url);
});

it('has a short figure on the report’s own page when no words changed, so it stays inside the card', async () => {
  reads.summary.mockResolvedValue(null);
  reads.comparison.mockResolvedValue(comparisonFromRow({ ...COMPARISON_ROW, sections: [COMPARISON_ROW.sections[2]] }));
  render(<>{await FilingSummaryPage({ params })}</>);
  const card = within(screen.getByRole('region', { name: 'Against last year’s report' }));
  expect(card.getByText('None of 1')).toBeTruthy();
  expect(card.getByRole('img').getAttribute('aria-label')).toBe('Two reports side by side: None of 1 parts changed');
});
