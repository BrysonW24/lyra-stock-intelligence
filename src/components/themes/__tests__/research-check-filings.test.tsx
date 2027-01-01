// @vitest-environment jsdom
/** A theme's own page lists the questions new SEC filings raise, and agrees with New evidence. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResearchCheck } from '@/components/themes/ResearchCheck';
import { evidenceWeek } from '@/lib/new-evidence';
import type { FilingQuestions } from '@/lib/theme-filings';
import { themeEvidence } from '@/lib/theme-library';
import { getThemeCompanies } from '@/lib/world-radar';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T08:00:00Z'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const slug = 'cybersecurity';
const all = getThemeCompanies(slug);
const quiet = all.find(({ openQuestion }) => !openQuestion)!;
const own = all.find(({ openQuestion }) => openQuestion)!;
const url = 'https://www.sec.gov/Archives/edgar/data/1/deal.htm';
const filed = (question: string) => ({ question, filed: '2026-12-16', url });
const filings: FilingQuestions = { bySymbol: { [quiet.symbol]: filed('Does its place here still hold?'), [own.symbol]: filed('Not this one?') }, read: 4, readOn: '2026-12-27' };

it('adds the filing’s question with a link to it, and keeps Lyra’s own', () => {
  render(<ResearchCheck slug={slug} filings={filings} />);
  const row = screen.getByText('Does its place here still hold?').closest('li')!;
  expect(row.textContent).toContain(quiet.name);
  expect(within(row).getByText('Open the filing').getAttribute('href')).toBe(url);
  expect(screen.queryByText('Not this one?')).toBeNull();
  expect(screen.getAllByText('Open the filing')).toHaveLength(1);
  expect(screen.getByText(`New SEC filings: 4 of ${all.length}, read 27 Dec`)).toBeTruthy();
});

it('says when no filing was read, and nothing where filings were not asked for', () => {
  render(<ResearchCheck slug={slug} filings={null} />);
  expect(screen.getByText('New SEC filings: not read')).toBeTruthy();
  cleanup();
  render(<ResearchCheck slug={slug} />);
  expect(screen.queryByText(/New SEC filings/)).toBeNull();
});

it('asks about the same companies as New evidence', () => {
  const here = themeEvidence(slug, '2026-12-28', filings.bySymbol).queue.filter(({ reason }) => reason === 'open-question').map(({ company }) => [company.symbol, company.openQuestion]);
  const there = evidenceWeek('2026-12-28', undefined, filings.bySymbol).questions.filter(({ theme }) => theme === slug).map(({ symbol, company }) => [symbol, company.openQuestion]);
  expect(here).toEqual(there);
  expect(here.map(([symbol]) => symbol)).toContain(quiet.symbol);
});
