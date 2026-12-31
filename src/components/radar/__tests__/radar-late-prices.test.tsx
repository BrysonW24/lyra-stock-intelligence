// @vitest-environment jsdom
/** Names with no new price on Today's scan (partial-on-pages-v3.html): counted at the top, listed under the ranking, opened by address. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RadarList } from '@/components/radar/RadarList';
import { demoDashboardData } from '@/lib/demo-data';
import { derivePrimeSetups } from '@/lib/prime-setups';
import { onesToWatch } from '@/lib/watch-reasons';
import type { LateName, SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', async () => {
  const { useMemo } = await import('react');
  return {
    useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
    usePathname: () => '/radar',
    useSearchParams: () => { const { search } = window.location; return useMemo(() => new URLSearchParams(search), [search]); },
  };
});
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
});
afterEach(cleanup);

const row = (symbol: string): SignalRow => ({ ...demoDashboardData.signals[0]!, symbol, companyName: `${symbol} Inc`, score: 80, status: 'strong_setup', sample: false, lastUpdated: '2026-12-31T00:05:00Z' });
const names = (count: number): LateName[] => Array.from({ length: count }, (_, i) => ({ symbol: `L${i}`, companyName: `Late ${i}`, priceDay: i ? '2026-12-24' : null }));
const radar = (late?: { names: LateName[]; of: number | null }, signals = [row('NVDA'), row('MU')]) =>
  render(<RadarList signals={signals} late={late} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} readAt="2026-12-31T00:05:00Z" readToday />);
const line = () => document.querySelector('[data-up-to-date]');

describe('names with no new price', () => {
  it('are counted at the top and listed under the ranking with the day of their last price', () => {
    radar({ names: names(8), of: 10 });
    expect(line()!.textContent).toBe('2 of 10 up to date');
    const list = within(screen.getByRole('region', { name: 'Not ranked' }));
    expect(list.getByText('Not ranked, 8')).toBeTruthy();
    expect(list.getByText('No price yet')).toBeTruthy();
    expect(list.getAllByText('Price from 24 Dec')).toHaveLength(5);
    fireEvent.click(list.getByRole('button', { name: '2 more' }));
    expect(list.getAllByText('Price from 24 Dec')).toHaveLength(7);
    expect(list.queryByRole('button', { name: /more/ })).toBeNull();
  });

  it('open from the line, with a square a name', () => {
    radar({ names: names(1), of: 99 });
    fireEvent.click(line()!);
    const sheet = within(screen.getByRole('dialog', { name: '98 of 99 up to date' }));
    expect(sheet.getByRole('img', { name: '98 of 99 squares filled' }).querySelectorAll('[data-square="late"]')).toHaveLength(1);
    expect(sheet.getByText('It comes back by itself when its price arrives.')).toBeTruthy();
  });

  it('open by address, and closing takes it out so the same link opens them again', () => {
    window.history.replaceState(null, '', '/radar?show=behind');
    radar({ names: names(2), of: 99 });
    const sheet = screen.getByRole('dialog', { name: '97 of 99 up to date' });
    fireEvent.click(within(sheet).getAllByRole('button', { name: /close/i })[0]!);
    expect(screen.queryByRole('dialog', { name: '97 of 99 up to date' })).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('says so when every name is up to date, when the count is not known, and when no name has a new price', () => {
    radar({ names: [], of: 99 });
    expect(line()!.textContent).toBe('99 of 99 up to date');
    expect(line()!.tagName).toBe('P');
    expect(screen.queryByRole('region', { name: 'Not ranked' })).toBeNull();
    cleanup();
    radar({ names: [], of: null });
    expect(line()!.textContent).toBe('How many are up to date is not known. Check the day beside each price.');
    cleanup();
    radar({ names: names(3), of: 3 }, []);
    expect(screen.getByText('None of the 3 has a new price')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    cleanup();
    radar();
    expect(line()).toBeNull();
  });

  it('are on no shortlist, and a shortlist they would have been on does not claim there was nothing', () => {
    const late = { ...row('NVDA'), late: true as const };
    const setups = derivePrimeSetups([late]);
    expect([setups.primeTotal, setups.closingInTotal]).toEqual([0, 0]);
    expect(onesToWatch([late], [])).toEqual({ ones: [], unread: 1 });
  });
});
