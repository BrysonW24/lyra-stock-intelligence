// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on Themes, Charts, Market's holding-up chart and Commodities. Each choice stays
 * with the page's entry in the browser's history: Back from a page it led to finds it as it was left, and a link to the
 * page starts as the page opens. Here "Back" is the page mounted again on the same entry, and "a link" is a new entry,
 * as in back-keeps-choice.test.tsx.
 */
import type { ReactElement, ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a> }));

import { CommoditiesCard, CommodityOpened, type ExposedRow } from '@/components/CommoditiesCard';
import { ChartsTabs } from '@/components/charts/ChartsTabs';
import { HoldingUpCard } from '@/components/market/HoldingUpCard';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import { COMMODITIES } from '@/lib/commodities';
import type { TurningRead } from '@/lib/market/turning-read';
import { getCapitalEvents, getThemes } from '@/lib/world-radar';

afterEach(cleanup);

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
/** A link to the page: a new entry, with only what Next puts there. */
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
/** Leaves the page and comes Back to the same entry. */
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
const pressed = (group: string, name: string | RegExp) => within(screen.getByRole('group', { name: group })).getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const chosen = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';

describe('Themes, on Back', () => {
  const newest = getCapitalEvents().slice(0, 8);
  // Example figures: one theme, two weeks.
  const turning: TurningRead = {
    status: 'ok', holding: null,
    turning: { asOf: '2026-12-23', themes: [{ theme: 'cybersecurity', companies: 11, counted: 11, points: [{ on: '2026-12-16', ahead: -9, week: 1 }, { on: '2026-12-23', ahead: -7, week: 5 }] }] },
  };
  const page = <ThemeRadar themes={getThemes()} newest={newest} turning={turning} />;

  it('is in the order left, with the news still opened', () => {
    render(page);
    expect(pressed('Order themes', 'Highest score')).toBe(true);
    press('Most capital');
    press(`Show ${newest.length - 3} more`);
    expect(kept()).toEqual({ 'themes.sort': 'capitalFlow', 'themes.news': true });

    leaveAndComeBack(page);
    expect(pressed('Order themes', 'Most capital')).toBe(true);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeTruthy();
  });

  it('is on Turning when that was the view left, and on the list for a reader who follows a link', () => {
    render(page);
    expect(chosen('List')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Turning' }));
    leaveAndComeBack(page);
    expect(chosen('Turning')).toBe(true);

    cleanup();
    followALink();
    render(page);
    expect(chosen('List')).toBe(true);
    expect(pressed('Order themes', 'Highest score')).toBe(true);
  });

  it('keeps no view where there is no switch, and reads none', () => {
    window.history.replaceState({ lyraKept: { 'themes.view': 'turning' } }, '', window.location.href);
    render(<ThemeRadar themes={getThemes()} newest={newest} />);
    expect(screen.queryByRole('radio', { name: 'Turning' })).toBeNull();
    // The list is drawn, with its order chips.
    expect(pressed('Order themes', 'Highest score')).toBe(true);
  });
});

describe('Charts, on Back', () => {
  const tabs = (first: 'Economy' | 'Portfolio') => <ChartsTabs portfolio={<p>My book</p>} pageMode="solo" defaultTab={first} />;

  it('is on the tab the reader chose', () => {
    render(tabs('Portfolio'));
    expect(pressed('Charts', 'Your book')).toBe(true);
    press('Markets');
    expect(kept()).toEqual({ 'charts.tab': 'Markets' });

    leaveAndComeBack(tabs('Portfolio'));
    expect(pressed('Charts', 'Markets')).toBe(true);
    expect(screen.queryByText('My book')).toBeNull();
  });

  it('still follows the page\'s own tab until one is chosen, and keeps none for that', () => {
    const view = render(tabs('Economy'));
    expect(pressed('Charts', 'Economy')).toBe(true);
    // Solo's book arrives from the device after the first draw.
    view.rerender(tabs('Portfolio'));
    expect(pressed('Charts', 'Your book')).toBe(true);
    expect(screen.getByText('My book')).toBeTruthy();
    expect(kept()).toBeUndefined();
    // Once chosen it is the reader's, whatever the page's own becomes.
    press('Commodities');
    view.rerender(tabs('Economy'));
    expect(pressed('Charts', 'Commodities')).toBe(true);
  });

  it('ignores a kept tab the page does not have', () => {
    window.history.replaceState({ lyraKept: { 'charts.tab': 'Crypto' } }, '', window.location.href);
    render(tabs('Portfolio'));
    expect(pressed('Charts', 'Your book')).toBe(true);
  });
});

describe('How many are holding up, on Back', () => {
  const card = <HoldingUpCard holding={{ names: 99, days: [['2026-01-05', 30, 97], ['2026-12-02', 77, 97], ['2026-12-23', 58, 97]] }} />;

  it('is on the time left, and on six months for a reader who follows a link', () => {
    render(card);
    expect(chosen('6M')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    leaveAndComeBack(card);
    expect(chosen('1Y')).toBe(true);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('5 Jan to 23 Dec');

    cleanup();
    followALink();
    render(card);
    expect(chosen('6M')).toBe(true);
  });
});

describe('Commodities, on Back', () => {
  const list = <CommoditiesCard prices={{ Gold: { price: 4545, dayPct: 1, session: '2026-12-23', per: 'troy ounce' }, 'Crude oil': { price: 58.5, dayPct: -2.5, session: '2026-12-23', per: 'barrel' } }} />;

  it('is on the group left, with the unpriced materials still all listed', () => {
    render(list);
    expect(pressed('Materials', /^All/)).toBe(true);
    const short = within(screen.getByRole('region', { name: 'No price yet' })).getAllByRole('listitem').length;
    press(/^Show all \d+$/);
    const whole = within(screen.getByRole('region', { name: 'No price yet' })).getAllByRole('listitem').length;
    expect(whole).toBeGreaterThan(short);

    leaveAndComeBack(list);
    expect(within(screen.getByRole('region', { name: 'No price yet' })).getAllByRole('listitem')).toHaveLength(whole);

    press('Energy');
    expect(kept()).toEqual({ 'commodities.all': true, 'commodities.group': 'Energy' });
    leaveAndComeBack(list);
    expect(pressed('Materials', 'Energy')).toBe(true);
  });
});

describe('One material, on Back', () => {
  // 126 days in a row, so every period is offered. Example closes.
  const DAYS = Array.from({ length: 126 }, (_, place) => new Date(Date.parse('2026-08-20T00:00:00Z') + place * 86_400_000).toISOString().slice(0, 10));
  const gold = COMMODITIES.find((one) => one.name === 'Gold')!;
  const companies: ExposedRow[] = Array.from({ length: 7 }, (_, i) => ({ symbol: `TST${i}`, company: `Example ${i}`, price: 'US$10.00', tone: 'flat' }));
  const page = (
    <CommodityOpened
      commodity={gold}
      price={{ price: 4545, dayPct: 1, session: '2026-12-23', per: 'troy ounce' }}
      line={{ days: DAYS, closes: DAYS.map((_, place) => 4300 + place * 2) }}
      companies={companies}
    />
  );
  const rows = () => within(screen.getByRole('region', { name: 'Scanned companies exposed' })).getAllByRole('listitem');

  it('is on the period left, with every company still listed', () => {
    render(page);
    expect(chosen('3M')).toBe(true);
    expect(rows()).toHaveLength(5);
    fireEvent.click(screen.getByRole('radio', { name: 'Max' }));
    press('Show all 7');
    expect(kept()).toEqual({ 'commodity.period': 'Max', 'commodity.companies': true });

    leaveAndComeBack(page);
    expect(chosen('Max')).toBe(true);
    expect(rows()).toHaveLength(7);

    cleanup();
    followALink();
    render(page);
    expect(chosen('3M')).toBe(true);
    expect(rows()).toHaveLength(5);
  });
});
