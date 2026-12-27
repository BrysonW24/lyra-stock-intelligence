// @vitest-environment jsdom
/** "Talked about more than usual" on Home, and its one reason under Ones to watch (mockups/news-coverage-v3.html, frames 4, 4a and 6b). */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TalkedAbout, withTalk } from '@/components/simple/TalkedAbout';
import type { TalkedToday } from '@/lib/news/read-talk';
import { demoDashboardData } from '@/lib/demo-data';

const name = (symbol: string, stories: number, usual: number) => ({ symbol, stories, usual, line: [...Array.from({ length: 29 }, () => usual), stories] });
const DAY = '2026-12-23';
const talked = (names: TalkedToday['names']): TalkedToday => ({ day: DAY, counted: 99, names });
const FOUR = [name('CRV', 9, 1), name('NWR', 14, 3), name('AXM', 26, 8), name('TSR', 15, 5)];
const rows = () => [...screen.getByTestId('talked-about').children].map((row) => row.textContent);

afterEach(cleanup);

describe('the names talked about more than usual', () => {
  it('lists the first three with their own usual, says how many there are, and ends at the radar', () => {
    render(<TalkedAbout talked={talked(FOUR)} data={demoDashboardData} />);
    expect(screen.getByRole('heading', { name: 'Talked about more than usual' })).toBeTruthy();
    expect(screen.getByText('3 of 4, each against its own usual · lines show 30 days')).toBeTruthy();
    expect(rows()).toEqual([
      expect.stringMatching(/CRV.*9 storiesusually 1$/), expect.stringMatching(/NWR.*14 storiesusually 3$/), expect.stringMatching(/AXM.*26 storiesusually 8$/), 'Open radarEvery name Lyra counts',
    ]);
    expect(screen.getByText('Stories: Finnhub, Wed 23 Dec').nextElementSibling!.textContent).toBe('A count, not good or bad news');
  });

  it('draws each line in grey, because more stories is not good news', () => {
    render(<TalkedAbout talked={talked(FOUR.slice(0, 1))} data={demoDashboardData} />);
    expect([...document.querySelectorAll('[data-line]')].map((line) => line.getAttribute('data-line'))).toEqual(['plain']);
    expect(screen.getByText('Each against its own usual · lines show 30 days')).toBeTruthy();
  });

  it('says so on a quiet day, and draws nothing while nothing is counted', () => {
    render(<TalkedAbout talked={talked([])} data={demoDashboardData} />);
    expect(rows()).toEqual(['No name todayEach of the 99 is near its own usual']);
    cleanup();
    expect(render(<TalkedAbout talked={null} data={demoDashboardData} />).container.innerHTML).toBe('');
  });
});

describe('the reason it adds under Ones to watch', () => {
  const army = { short: 'Army contract, US$48m so far', long: 'Army contract, US$48m so far', from: 'USAspending · 21 Dec' };

  it('comes after the reasons already there, says the usual, and names its source', () => {
    const { bySymbol, sources } = withTalk({ bySymbol: { NWR: [army] }, sources: ['Contracts: USAspending'] }, talked(FOUR));
    expect(bySymbol.NWR).toEqual([army, { short: 'In the news: 14 stories, usually 3', long: 'In the news: 14 stories on Wed 23 Dec, usually 3 a day', from: 'Finnhub · Wed 23 Dec' }]);
    expect(sources).toEqual(['Contracts: USAspending', 'Stories: Finnhub']);
  });

  it('changes nothing on a quiet day or while nothing is counted', () => {
    const before = { bySymbol: { NWR: [army] }, sources: ['Contracts: USAspending'] };
    expect(withTalk(before, talked([]))).toBe(before);
    expect(withTalk(before, null)).toBe(before);
  });
});
