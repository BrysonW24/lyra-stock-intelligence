// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on a company's own pages: All coverage (time shown, the day opened, every unusual
 * day, all stories, all outlets), Against its industry (the period) and Ahead or behind (sector or index). "Back" is
 * the page mounted again on the same entry in the browser's history, and "a link" is a new entry, as in
 * back-keeps-choice.test.tsx. Every company, outlet and figure here is made up.
 */
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndustryView } from '@/lib/market/against-industry';
import type { TalkDay } from '@/lib/news/talk';
import type { Closes } from '../how-it-is-doing';

const mocks = vi.hoisted(() => ({ closes: vi.fn(), line: vi.fn(), sector: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('@/lib/market/daily-closes', () => ({ readDailyCloses: mocks.closes }));
vi.mock('@/lib/market/sector-line', async (load) => ({ ...(await load<typeof import('@/lib/market/sector-line')>()), readSectorLine: mocks.line }));
vi.mock('@/lib/market/sectors', async (load) => ({ ...(await load<typeof import('@/lib/market/sectors')>()), sectorOf: mocks.sector }));

import { AgainstIndustryView } from '../AgainstIndustryView';
import { AheadOrBehind } from '../AheadOrBehind';
import { AllCoverage } from '../AllCoverage';

const startAt = (address: string) => window.history.replaceState(null, '', address);
beforeEach(() => {
  window.sessionStorage.clear();
  startAt('/tickers/TSTA');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  startAt('/');
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
const checked = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';

describe('All coverage, on Back', () => {
  // A year of days to Wed 23 Dec 2026: two stories a day, and seven unusual days in the last three months.
  const LAST = Date.UTC(2026, 11, 23);
  const LOUD = ['2026-12-17', '2026-12-10', '2026-12-03', '2026-11-26', '2026-11-19', '2026-11-12', '2026-11-05'];
  const days: TalkDay[] = Array.from({ length: 364 }, (_, place) => {
    const day = new Date(LAST - (363 - place) * 86_400_000).toISOString().slice(0, 10);
    return { day, stories: LOUD.includes(day) ? 12 : 2, usual: 2, unusual: LOUD.includes(day) };
  });
  const stories = Array.from({ length: 8 }, (_, i) => ({ title: `Example headline ${i + 1}`, outlet: `Example outlet ${i + 1}`, when: '17 Dec, 2:20pm', day: '2026-12-17', href: `https://example.com/story-${i + 1}`, external: true }));
  const outlets = Array.from({ length: 7 }, (_, i) => ({ name: `Example outlet ${i + 1}`, stories: 7 - i }));
  const page = (
    <AllCoverage symbol="TSTA" days={days} closes={days.map(() => 100)} stories={stories} storiesTotal={8} firstHeld="2026-12-16" lastHeld="2026-12-23" linked
      outlets={outlets} heldDays="16 Dec to 23 Dec" usualSaid="2" others={null} />
  );
  const overTime = () => within(screen.getByRole('region', { name: 'Stories over time' }));
  const dayRows = () => overTime().getAllByRole('button').filter((row) => row.hasAttribute('aria-expanded'));
  const headlines = () => within(screen.getByRole('region', { name: 'Stories, newest first' })).getAllByRole('link').length;
  const outletsNamed = () => within(screen.getByRole('region', { name: 'Who is talking about it' })).getAllByText(/^Example outlet \d$/).length;

  it('keeps the time shown, and opens on three months when a link is followed to the page', () => {
    render(page);
    expect(checked('3M')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(kept()).toMatchObject({ 'coverage.span': '1Y' });

    leaveAndComeBack(page);
    expect(checked('1Y')).toBe(true);

    cleanup();
    followALink();
    render(page);
    expect(checked('3M')).toBe(true);
  });

  it('keeps the day opened and every unusual day listed', () => {
    render(page);
    expect(dayRows()).toHaveLength(5);
    fireEvent.click(overTime().getByRole('button', { name: 'All 7 unusual days' }));
    fireEvent.click(overTime().getByRole('button', { name: /^Thu 5 Nov/ }));
    expect(kept()).toMatchObject({ 'coverage.every': true, 'coverage.day': '2026-11-05' });

    leaveAndComeBack(page);
    expect(dayRows()).toHaveLength(7);
    expect(overTime().getByRole('button', { name: /^Thu 5 Nov/ }).getAttribute('aria-expanded')).toBe('true');

    // Another time shown starts its list again, as it did before.
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(kept()).toMatchObject({ 'coverage.span': '1M', 'coverage.every': false, 'coverage.day': null });
  });

  it('keeps all the stories and all the outlets opened', () => {
    render(page);
    expect(headlines()).toBe(3);
    expect(outletsNamed()).toBe(5);
    fireEvent.click(screen.getByRole('button', { name: /^All 8 stories/ }));
    fireEvent.click(screen.getByRole('button', { name: /^2 more outlets/ }));
    expect(kept()).toEqual({ 'coverage.stories': true, 'coverage.outlets': true });

    leaveAndComeBack(page);
    expect(headlines()).toBe(8);
    expect(outletsNamed()).toBe(7);
  });

  it('ignores a kept time the switch does not have, and a kept day that is not counted here', () => {
    window.history.replaceState({ lyraKept: { 'coverage.span': 'toString', 'coverage.day': '2020-01-01', 'coverage.every': 'yes' } }, '', '/tickers/TSTA/coverage');
    render(page);
    expect(checked('3M')).toBe(true);
    expect(dayRows()).toHaveLength(5);
    expect(dayRows().every((row) => row.getAttribute('aria-expanded') === 'false')).toBe(true);
  });
});

describe('Against its industry, on Back', () => {
  const others = ['TSTB', 'TSTC', 'TSTD', 'TSTE', 'TSTF', 'TSTG'].map((symbol, i) => ({ symbol, tenths: 12 - i * 4 }));
  const close: IndustryView = { span: 'close', from: '2026-12-29', to: '2026-12-30', mine: 24, others, leftOut: [], middle: 2, ahead: 22, chart: null };
  const months: IndustryView = { ...close, span: '3M', from: '2026-09-30', mine: 142, middle: 42, ahead: 100, chart: { days: ['2026-09-30', '2026-11-13', '2026-12-30'], mine: [0, 6, 14.2], middle: [0, 2, 4.2] } };
  const page = <AgainstIndustryView symbol="TSTA" views={[close, months]} latest />;

  it('keeps the period, and opens on three months when a link is followed to the page', () => {
    render(page);
    expect(checked('3M')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Last close' }));
    expect(kept()).toEqual({ 'industry.span': 'close' });

    leaveAndComeBack(page);
    expect(checked('Last close')).toBe(true);

    cleanup();
    followALink();
    render(page);
    expect(checked('3M')).toBe(true);
  });

  it('ignores a kept period this stock\'s record does not cover', () => {
    window.history.replaceState({ lyraKept: { 'industry.span': '1Y' } }, '', '/tickers/TSTA/industry');
    render(page);
    expect(checked('3M')).toBe(true);
  });
});

describe('Ahead or behind, on Back', () => {
  const DAYS: string[] = [];
  for (let at = Date.UTC(2025, 5, 2); at <= Date.UTC(2026, 11, 23); at += 86_400_000) {
    if (new Date(at).getUTCDay() % 6 !== 0) DAYS.push(new Date(at).toISOString().slice(0, 10));
  }
  const steps = (start: number, turn: string, after: number): Closes => ({ dates: DAYS, closes: DAYS.map((day) => (day > turn ? after : start)), lastDayFinished: true });
  const card = async () => <>{await AheadOrBehind({ symbol: 'TSTA' })}</>;

  beforeEach(() => {
    mocks.closes.mockImplementation(async (symbol: string) => (symbol.startsWith('^') ? steps(5000, '2026-10-01', 5450) : steps(100, '2026-12-01', 128.4)));
    mocks.line.mockResolvedValue({ ...steps(200, '2026-10-01', 234.4), symbol: 'XLK', label: 'Technology sector fund (XLK)' });
    mocks.sector.mockReturnValue({ id: 'technology', name: 'Technology', from: 'wikipedia' });
  });

  it('keeps the index chosen, and opens on the sector when a link is followed to the page', async () => {
    const page = await card();
    render(page);
    expect(checked('Technology')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'S&P 500' }));
    expect(kept()).toEqual({ 'lead.side': 'index' });

    leaveAndComeBack(page);
    expect(checked('S&P 500')).toBe(true);
    expect(screen.getByText('Ahead of the S&P 500')).toBeTruthy();

    cleanup();
    followALink();
    render(page);
    expect(checked('Technology')).toBe(true);
  });

  it('ignores a kept side the card does not offer', async () => {
    window.history.replaceState({ lyraKept: { 'lead.side': 'toString' } }, '', '/tickers/TSTA');
    render(await card());
    expect(checked('Technology')).toBe(true);
  });
});
