/** @vitest-environment jsdom */
/** "How much Lyra has read" and the page behind it (mockups/evidence-coverage-v3.html), for the drawing's own company. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { evidenceOf } from '@/lib/research/evidence';
import { FACTORS, type CompanyFactors, type Factor, type FactorReading } from '@/lib/research/factors';
import { EvidenceCard } from '../EvidenceCard';
import { EvidenceScreen } from '../EvidenceScreen';
import { missingWords } from '../evidence-words';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
afterEach(cleanup);

const BLANK = { value: null, figures: {}, source: '', asOf: null, publicOn: null, readAt: null, missing: null };
const company = (symbol: string, value: number, changes: Partial<Record<Factor, Partial<FactorReading>>> = {}): CompanyFactors => {
  const readings = FACTORS.map((factor) => ({ ...BLANK, factor, value: changes[factor]?.missing ? null : value, asOf: '2026-12-30', ...changes[factor] }));
  return { symbol, factors: readings.map((reading) => reading.value), readings };
};
const gone = (missing: FactorReading['missing'], more: Partial<FactorReading> = {}) => ({ missing, asOf: null, ...more });
/** Four kinds missing, each for a different reason: 72 of 100 for six months. */
const AMD = company('AMD', 0, {
  funds: gone('not-applicable'),
  insiders: gone('too-old', { asOf: '2026-12-11', readAt: '2026-12-12T02:00:00Z' }),
  awards: gone('not-collected', { asOf: '2026-12-30' }),
  news: gone('not-read'),
});
const evidence = (rows = [company('TOP', 1), AMD, company('LOW', -1)], symbol = 'AMD') => evidenceOf(rows, symbol)!;
const words = (node: Element) => node.textContent!.replace(/\s+/g, ' ').trim();
const area = (name: string) => screen.getByRole('region', { name });

it('the card shows the points as squares, what is missing, and the way to all nine', () => {
  const { container } = render(<EvidenceCard evidence={evidence()} />);
  // Funds 8, insiders 7, contracts 3 and news 10 of the 100 are missing.
  expect(screen.getByRole('img', { name: '72 of 100 squares filled' })).toBeTruthy();
  expect([container.querySelectorAll('[data-square="read"]').length, container.querySelectorAll('[data-square="not"]').length]).toEqual([72, 28]);
  expect(screen.getByText('Missing: news, big funds, insiders, US contracts.')).toBeTruthy();
  expect(screen.getByRole('link', { name: /See all nine/ }).getAttribute('href')).toBe('/tickers/AMD/evidence');
});

it('the page gives every kind its source and day, or why it is missing', () => {
  render(<EvidenceScreen evidence={evidence()} />);
  const read = words(area('Read, 72 points'));
  expect(read).toContain("Price setup 25Lyra's recovery score · 30 Dec");
  expect(read).toContain('Company figures 20Finnhub · 30 Dec');
  const missing = area('Missing, 28 points');
  expect(within(missing).getAllByRole('listitem').map(words)).toEqual([
    'News 10Did not loadTry again',
    'Big funds 8No fund Lyra follows names it',
    'Insiders 7Too old: read 12 Dec, limit 14 days',
    'US contracts 3No match in US contract records',
  ]);
  // Only a failed read can be mended by asking again.
  expect(within(missing).getAllByRole('button')).toHaveLength(1);
});

it('says the place and that it is too early to say it works, on all three horizons', () => {
  render(<EvidenceScreen evidence={evidence()} />);
  for (const [choice, place] of [['Recovery', '2nd of 3 for recovery'], ['6 months', '2nd of 3 for six months'], ['3 years', '2nd of 3 for three years']] as const) {
    fireEvent.click(screen.getByRole('radio', { name: choice }));
    expect(screen.getByText(place)).toBeTruthy();
    expect(screen.getByText('Too early to say it works')).toBeTruthy();
    expect(screen.getByText('It is too early to say it works.')).toBeTruthy();
  }
  // No day has been saved yet, so the wait is counted from the first one and never from today.
  expect(screen.getByText('Time from the first saved day to a first check')).toBeTruthy();
});

it('says the place can change only while a kind it counts did not load', () => {
  render(<EvidenceScreen evidence={evidence()} />);
  expect(screen.getByText('This can change once everything loads')).toBeTruthy();
  cleanup();
  render(<EvidenceScreen evidence={evidence([company('TOP', 1), company('AMD', 0, { funds: gone('not-read'), news: gone('not-collected') })])} />);
  // Funds count for nothing in recovery, so its place stands.
  fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
  expect(screen.getByText('Every company with evidence is ranked')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: '3 years' }));
  expect(screen.getByText('This can change once everything loads')).toBeTruthy();
});

it('still shows the kinds a horizon does not count', () => {
  render(<EvidenceScreen evidence={evidence()} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
  expect(within(area('Not counted for recovery')).getAllByRole('listitem')).toHaveLength(4);
  expect(screen.getAllByRole('listitem').filter((item) => item.closest('section')?.getAttribute('aria-label') !== 'Does the ranking work?')).toHaveLength(9);
});

it('ranks a company with very little read, and shows how little', () => {
  const thin = company('THIN', 1, Object.fromEntries(FACTORS.filter((factor) => factor !== 'chain').map((factor) => [factor, gone('not-collected')])));
  render(<EvidenceScreen evidence={evidence([company('TOP', 1), thin], 'THIN')} />);
  expect(screen.getByRole('img', { name: '5 of 100 squares filled' })).toBeTruthy();
  expect(screen.getByText(/of 2 for six months$/)).toBeTruthy();
});

it('says nothing was read only when nothing was, and never for a failed read', () => {
  const all = (reason: FactorReading['missing']) => company('NEW', 0, Object.fromEntries(FACTORS.map((factor) => [factor, gone(reason)])));
  render(<EvidenceScreen evidence={evidence([all('not-collected')], 'NEW')} />);
  expect(screen.getByText('Nothing read for this company yet')).toBeTruthy();
  cleanup();
  render(<EvidenceScreen evidence={evidence([all('not-read')], 'NEW')} />);
  expect(screen.queryByText('Nothing read for this company yet')).toBeNull();
  expect(screen.getByText('No place for six months')).toBeTruthy();
});

it('dates an old figure by the day its limit counts from', () => {
  const old = (factor: Factor) => evidence([company('OLD', 0, { [factor]: gone('too-old', { asOf: '2026-12-10', readAt: '2026-12-29T02:00:00Z' }) })], 'OLD').horizons['six-month'].parts.find((part) => part.factor === factor)!;
  expect(missingWords(old('financial'))).toBe('Too old: from 10 Dec, limit 8 days');
  expect(missingWords(old('insiders'))).toBe('Too old: read 29 Dec, limit 14 days');
});

it('never calls insiders Lyra has not read "none", and says when a company\'s insiders file nothing with SEC', () => {
  const insiders = (reason: FactorReading['missing']) => evidence([company('TSM', 0, { insiders: gone(reason) })], 'TSM').horizons['six-month'].parts.find((part) => part.factor === 'insiders')!;
  expect(missingWords(insiders('not-collected'))).toBe('Not read yet');
  expect(missingWords(insiders('not-applicable'))).toBe('Its insiders file nothing with SEC');
  expect(missingWords(insiders('not-read'))).toBe('Did not load');
  render(<EvidenceScreen evidence={evidence([company('TOP', 1), company('TSM', 0, { insiders: gone('not-collected') }), company('LOW', -1)], 'TSM')} />);
  expect(within(area('Missing, 7 points')).getAllByRole('listitem').map(words)).toEqual(['Insiders 7Not read yet']);
  expect(screen.queryByText(/No insider filings held/)).toBeNull();
});

it('says no contract match only for a search that ran, and not read yet for a company nobody has looked for', () => {
  const awards = (asOf: string | null) => evidence([company('MSFT', 0, { awards: gone('not-collected', { asOf }) })], 'MSFT').horizons['six-month'].parts.find((part) => part.factor === 'awards')!;
  expect(missingWords(awards('2026-12-30'))).toBe('No match in US contract records');
  expect(missingWords(awards(null))).toBe('Not read yet');
  expect(missingWords({ ...awards('2026-12-30'), figures: { awardsUsd: 0 } })).toBe('Contract total known, market value unavailable');
});

it('with no news, claims no number of days and not that there were no headlines', () => {
  const news = evidence([company('MCHP', 0, { news: gone('not-collected') })], 'MCHP').horizons['six-month'].parts.find((part) => part.factor === 'news')!;
  expect(missingWords(news)).toBe('No story Lyra is sure is about it');
});

it('never says buy, sell or a chance', () => {
  const { container } = render(<><EvidenceCard evidence={evidence()} /><EvidenceScreen evidence={evidence()} /></>);
  expect(words(container)).not.toMatch(/\b(buy|sell|chance|likely to|accura\w+|grade)\b/i);
});
