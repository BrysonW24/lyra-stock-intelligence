// @vitest-environment jsdom
/** New evidence with a question asked by a new SEC filing: it opens the filing, and the page says how many companies were read. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { NewEvidence } from '@/components/themes/NewEvidence';
import type { FilingQuestions } from '@/lib/theme-filings';
import type { ThemeCompany } from '@/lib/world-radar';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }), usePathname: () => '/themes/new-evidence', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

const company = (symbol: string, name: string, over: Partial<ThemeCompany> = {}): ThemeCompany => ({
  symbol, name, theme: 'power-grid', nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: '', evidence: 0, evidenceSummary: `${name} said so.`,
  financialQuality: 0, liquidity: 0, crowding: 0, hypeRisk: 0, dilutionRisk: 0, risks: [], sourceDate: '2026-11-02', sourceUrl: 'https://www.sec.gov/Archives/example/report.htm', ...over,
});
const COMPANIES = [company('XAAA', 'Alder'), company('XBBB', 'Birch', { openQuestion: 'Is the plant built?' })];
const FILED = 'https://www.sec.gov/Archives/edgar/data/1/deal.htm';
const FILINGS: FilingQuestions = {
  bySymbol: { XAAA: { question: 'Does its place here still hold, after it told the SEC on 16 Dec 2026 that a major agreement ended?', filed: '2026-12-16', url: FILED } },
  read: 1,
  readOn: '2026-12-30',
};

afterEach(cleanup);
const draw = (filings?: FilingQuestions | null) => act(async () => void render(<NewEvidence today="2026-12-31" industries={Promise.resolve({})} filings={filings} companies={COMPANIES} />));
const openFrom = async (name: string) => {
  await act(async () => void fireEvent.click(within(screen.getByTestId('questions-phone')).getByRole('button', { name: new RegExp(name) })));
  return within(screen.getByRole('dialog', { name }));
};

it('lists the question and opens both the filing and the source', async () => {
  await draw(FILINGS);
  expect(screen.getByRole('button', { name: '2 Questions' })).toBeTruthy();
  const sheet = await openFrom('Alder');
  expect(sheet.getByText(/a major agreement ended/)).toBeTruthy();
  expect(sheet.getByRole('link', { name: /Open the filing/ }).getAttribute('href')).toBe(FILED);
  expect(sheet.getByRole('link', { name: /Open the source/ }).getAttribute('href')).toBe('https://www.sec.gov/Archives/example/report.htm');
});

it('gives a question of Lyra’s own no filing link', async () => {
  await draw(FILINGS);
  const sheet = await openFrom('Birch');
  expect(sheet.getByText('Is the plant built?')).toBeTruthy();
  expect(sheet.queryByRole('link', { name: /Open the filing/ })).toBeNull();
});

it('says how many companies’ filings were read and when, or that none were', async () => {
  await draw(FILINGS);
  expect(screen.getByText('New SEC filings: 1 of 2, read 30 Dec')).toBeTruthy();
  cleanup();
  await draw(null);
  expect(screen.getByText('New SEC filings: not read')).toBeTruthy();
  expect(screen.getByRole('button', { name: '1 Question' })).toBeTruthy();
});
