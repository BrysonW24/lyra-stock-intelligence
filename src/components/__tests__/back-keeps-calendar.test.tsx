// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on the Calendar, All topics, What Lyra found and a theme's Deals, Private and
 * Governments. Each choice stays with the page's entry in the browser's history: Back from a page it led to finds it
 * as it was left, and a link to the page starts as the page opens. Here "Back" is the page mounted again on the same
 * entry, and "a link" is a new entry, as in back-keeps-choice.test.tsx.
 */
import type { ReactElement, ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }),
  usePathname: () => '/findings',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a> }));

import { CalendarView } from '@/components/calendar/CalendarView';
import { EducationHub } from '@/components/education/EducationHub';
import { FindingsFeed } from '@/components/findings/FindingsFeed';
import { PartTabs } from '@/components/themes/page/PartTabs';
import type { CalendarEvent } from '@/lib/calendar';
import { EDUCATION_MODULES } from '@/lib/education';
import type { SignalRow } from '@/types/scanner';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
/** A link to the page: a new entry, with only what Next puts there. */
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
/** Leaves the page and comes Back to the same entry. */
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pressed = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

describe('Calendar, on Back', () => {
  // Example dates for example tickers.
  const events: CalendarEvent[] = [
    { id: 'e1', date: '2026-12-11', type: 'earnings', ticker: 'TSTA', title: 'TSTA Earnings', importance: 'high' },
    { id: 'e2', date: '2026-12-15', type: 'macro', ticker: null, title: 'Example rate decision', importance: 'high' },
    { id: 'e3', date: '2026-12-16', type: 'earnings', ticker: 'TSTB', title: 'TSTB Earnings', importance: 'medium' },
  ];
  const signals = ['TSTA', 'TSTB'].map((symbol) => ({ symbol, status: 'no_signal' })) as unknown as SignalRow[];
  const page = <CalendarView signals={signals} events={events} source="live" todayIso="2026-12-10" ownSymbols={['TSTA']} />;
  const row = (ticker: string) => screen.queryByRole('button', { name: new RegExp(`^${ticker}.*Earnings`) });
  const monthGrid = () => screen.queryByRole('region', { name: /, by day$/ });

  it('is on the type and the day left', () => {
    render(page);
    press('Earnings');
    press('Fri 11 Dec, Earnings');
    expect([Boolean(row('TSTA')), Boolean(row('TSTB'))]).toEqual([true, false]);
    expect(kept()).toEqual({ 'calendar.type': 'earnings', 'calendar.day': '2026-12-11' });

    leaveAndComeBack(page);
    expect(pressed('Earnings')).toBe(true);
    expect([Boolean(row('TSTA')), Boolean(row('TSTB'))]).toEqual([true, false]);
    expect(screen.getByRole('button', { name: 'Show all dates' })).toBeTruthy();

    cleanup();
    followALink();
    render(page);
    expect(pressed('All')).toBe(true);
    expect([Boolean(row('TSTA')), Boolean(row('TSTB'))]).toEqual([true, true]);
  });

  it('is still on My names', () => {
    render(page);
    press('My names');
    expect(row('TSTB')).toBeNull();
    leaveAndComeBack(page);
    expect(pressed('My names')).toBe(true);
    expect(row('TSTB')).toBeNull();
  });

  it('ignores a kept day outside the 30 days the list covers, and a type it does not have', () => {
    window.history.replaceState({ lyraKept: { 'calendar.day': '2026-11-01', 'calendar.type': 'toString' } }, '', window.location.href);
    render(page);
    expect(pressed('All')).toBe(true);
    expect([Boolean(row('TSTA')), Boolean(row('TSTB'))]).toEqual([true, true]);
    expect(screen.queryByRole('button', { name: 'Show all dates' })).toBeNull();
  });

  it('ignores a kept day that is not a day', () => {
    window.history.replaceState({ lyraKept: { 'calendar.day': '2026-12-1x' } }, '', window.location.href);
    render(page);
    expect([Boolean(row('TSTA')), Boolean(row('TSTB'))]).toEqual([true, true]);
    expect(screen.queryByRole('button', { name: 'Show all dates' })).toBeNull();
  });

  it('keeps the month a reader picked on a phone, and the week for one who follows a link', () => {
    render(page);
    expect(monthGrid()).toBeNull();
    expect(kept()).toBeUndefined();
    press('More');
    press('Month view');
    expect(monthGrid()).toBeTruthy();
    expect(kept()).toMatchObject({ 'calendar.month': true });

    leaveAndComeBack(page);
    expect(monthGrid()).toBeTruthy();
    expect(document.querySelector('[data-week-card]')).toBeNull();

    cleanup();
    followALink();
    render(page);
    expect(monthGrid()).toBeNull();
    expect(document.querySelector('[data-week-card]')).toBeTruthy();
  });

  it('starts again from the window\'s own view when the window crosses the width, as it always did', () => {
    const wide = { matches: false, listeners: [] as (() => void)[] };
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return wide.matches; },
      addEventListener: (_: string, heard: () => void) => wide.listeners.push(heard),
      removeEventListener: () => {},
    }));
    render(page);
    press('More');
    press('Month view');
    expect(monthGrid()).toBeTruthy();
    // The same narrow window reports again: the pick goes, and the week is back.
    act(() => wide.listeners.forEach((heard) => heard()));
    expect(monthGrid()).toBeNull();
    expect(kept()).toMatchObject({ 'calendar.month': null });
  });
});

describe('All topics, on Back', () => {
  const rows = () => within(screen.getByRole('region', { name: 'Topics' })).getAllByRole('link');
  const search = () => screen.getByPlaceholderText('Search topics...') as HTMLInputElement;

  it('still shows every topic', () => {
    render(<EducationHub />);
    expect(rows()).toHaveLength(8);
    press(`Show all ${EDUCATION_MODULES.length}`);
    leaveAndComeBack(<EducationHub />);
    expect(rows()).toHaveLength(EDUCATION_MODULES.length);

    cleanup();
    followALink();
    render(<EducationHub />);
    expect(rows()).toHaveLength(8);
  });

  it('still has the search and the category', () => {
    render(<EducationHub />);
    // A Risk topic's own name, so the search finds it.
    const words = EDUCATION_MODULES.find((topic) => topic.category === 'Risk')!.title.toLowerCase();
    press('Risk');
    fireEvent.change(search(), { target: { value: words } });
    const found = rows().length;
    expect(kept()).toEqual({ 'lessons.category': 'Risk', 'lessons.search': words });

    leaveAndComeBack(<EducationHub />);
    expect(search().value).toBe(words);
    expect(pressed('Risk')).toBe(true);
    expect(rows()).toHaveLength(found);
  });

  it('ignores a kept category the list does not have', () => {
    window.history.replaceState({ lyraKept: { 'lessons.category': 'Astrology', 'lessons.search': 7 } }, '', window.location.href);
    render(<EducationHub />);
    expect(pressed(`All ${EDUCATION_MODULES.length}`)).toBe(true);
    expect(search().value).toBe('');
  });
});

describe('What Lyra found, on Back', () => {
  it('is on the group left', () => {
    render(<FindingsFeed />);
    const chips = () => within(screen.getByRole('group', { name: 'Findings' })).getAllByRole('button');
    expect(chips()[0]!.getAttribute('aria-pressed')).toBe('true');
    const second = chips()[1]!.textContent!;
    fireEvent.click(chips()[1]!);
    leaveAndComeBack(<FindingsFeed />);
    expect(chips().find((chip) => chip.getAttribute('aria-pressed') === 'true')?.textContent).toBe(second);

    cleanup();
    followALink();
    render(<FindingsFeed />);
    expect(chips()[0]!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('A theme\'s Deals, Private and Governments, on Back', () => {
  const tabs = [{ name: 'Deals', panel: <p>Example deals</p> }, { name: 'Private', panel: <p>Example private companies</p> }] as const;
  const block = <PartTabs label="Who is paying" tabs={tabs} />;
  const chosen = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';

  it('is on the tab left, under the block\'s own name', () => {
    render(block);
    expect(chosen('Deals')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Private' }));
    expect(kept()).toEqual({ 'part.Who is paying': 'Private' });
    leaveAndComeBack(block);
    expect(chosen('Private')).toBe(true);
    expect(screen.getByText('Example deals').parentElement?.hidden).toBe(true);
  });

  it('ignores a kept tab the block no longer has', () => {
    window.history.replaceState({ lyraKept: { 'part.Who is paying': 'Governments' } }, '', window.location.href);
    render(block);
    expect(chosen('Deals')).toBe(true);
  });
});
