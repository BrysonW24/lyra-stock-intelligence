// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on the two pages that give an opened row an entry of its own in the browser's
 * history: Government contracts and Stored data. The choices stay on the list's entry, and are put on the opened row's
 * entry too, so Back to either finds them. "Back" is the page mounted again on the same entry, and "a link" is a new
 * entry, as in back-keeps-choice.test.tsx. Every company and figure here is made up.
 */
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/data',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
// No price is read here.
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import { StoredDataView } from '@/components/data/StoredDataView';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import type { GovAward } from '@/lib/gov-awards';
import { STORED_TABLES, type StoredTableData } from '@/lib/stored-tables';

const startAt = (address: string) => window.history.replaceState(null, '', address);
beforeEach(() => startAt('/'));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  startAt('/');
});

type Entry = { lyraKept?: Record<string, unknown>; lyraAward?: string; storedRow?: string } | null;
const entry = () => window.history.state as Entry;
const kept = () => entry()?.lyraKept;
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').find((chip) => chip.getAttribute('aria-pressed') === 'true')?.textContent;

describe('Government contracts, on Back', () => {
  const award = (id: string, symbol: string, amountUsd: number, date: string, theme: string): GovAward => ({
    id: `usa-${id}`, region: 'US', kind: 'contract', agency: 'Department of Example', recipient: `${symbol} INC`, tickers: [symbol], theme,
    amount: `$${amountUsd.toLocaleString('en-US')}`, amountUsd, date, summary: `Example works ${id}. More of it.`, why: '',
    source: { name: 'USAspending', domain: 'usaspending.gov', url: `https://www.usaspending.gov/award/${id}` },
  });
  const AWARDS = [
    award('a', 'TSTA', 4_600_000, '2025-09-24', 'power-grid'), award('b', 'TSTA', 400_000, '2026-04-13', 'power-grid'),
    award('c', 'TSTB', 314_000, '2026-04-13', 'defence-drones'), award('d', 'TSTC', 6_000, '2026-08-27', 'defence-drones'), award('e', 'TSTD', 500, '2025-12-29', 'defence-drones'),
  ];
  const THEMES = { 'defence-drones': 'Defence & Drones', 'power-grid': 'Power Grid' };
  const page = <GovAwardsView awards={AWARDS} themes={THEMES} watchThemes={Object.keys(THEMES)} readStatus="complete" fetchedAt="2026-12-24T06:34:00Z" />;
  const every = () => within(screen.getByRole('region', { name: 'Every contract' }));
  const winners = () => within(screen.getByRole('region', { name: 'Who is winning them' }));
  const listed = () => [...screen.getByRole('region', { name: 'Every contract' }).querySelectorAll<HTMLElement>('[data-award]')].map((row) => row.dataset.award);
  const newest = () => every().getByRole('radio', { name: 'Newest' }).getAttribute('aria-checked') === 'true';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T06:34:00Z') });
    startAt('/awards');
  });

  it('keeps the order, every contract shown and every company shown, and opens as usual from a link', () => {
    render(page);
    expect(listed()).toHaveLength(4);
    fireEvent.click(every().getByRole('radio', { name: 'Newest' }));
    fireEvent.click(every().getByRole('button', { name: 'Show all 5' }));
    fireEvent.click(winners().getByRole('button', { name: 'Show all 4 companies' }));
    expect(kept()).toEqual({ 'awards.order': 'newest', 'awards.all': true, 'awards.companies': true });

    leaveAndComeBack(page);
    expect(newest()).toBe(true);
    expect(listed()).toHaveLength(5);
    expect(listed()[0]).toBe('usa-d');
    expect(winners().getAllByRole('listitem')).toHaveLength(4);

    cleanup();
    followALink();
    render(page);
    expect(newest()).toBe(false);
    expect(listed()).toHaveLength(4);
    expect(winners().getAllByRole('listitem')).toHaveLength(3);
  });

  it('keeps the theme', () => {
    render(page);
    const theme = every().getByRole('group', { name: 'Theme' });
    const chip = within(theme).getAllByRole('button')[1]!;
    const name = chip.textContent;
    fireEvent.click(chip);
    expect(kept()).toMatchObject({ 'awards.theme': expect.stringMatching(/^(power-grid|defence-drones)$/) });
    const shown = listed();

    leaveAndComeBack(page);
    expect(pressed('Theme')).toBe(name);
    expect(listed()).toEqual(shown);
  });

  it('puts the choices on an opened contract\'s own entry, and Back from there finds them', async () => {
    render(page);
    fireEvent.click(every().getByRole('radio', { name: 'Newest' }));
    const before = window.history.length;
    fireEvent.click(document.querySelector<HTMLElement>('[data-award="usa-d"]')!);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example works d');
    // The opened contract is an entry of its own, and holds the choices beside what it names.
    expect(window.history.length).toBe(before + 1);
    // Choosing an order closes "Show all", as before, so both are kept.
    const chosen = { 'awards.order': 'newest', 'awards.all': false };
    expect(entry()).toEqual({ lyraAward: 'usa-d', lyraKept: chosen });

    // Back from a page the contract led to: the contract is open again.
    leaveAndComeBack(page);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Example works d');
    // Its own Back goes to the list, in the order that was chosen.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Government contracts');
    expect(newest()).toBe(true);
    await waitFor(() => expect(entry()).toEqual({ lyraKept: chosen }));
  });

  it('ignores a kept theme no contract here is in, and an order the page does not have', () => {
    window.history.replaceState({ lyraKept: { 'awards.theme': 'toString', 'awards.order': 'constructor', 'awards.all': 'yes' } }, '', '/awards');
    render(page);
    expect(pressed('Theme')).toBe('All');
    expect(newest()).toBe(false);
    expect(listed()).toHaveLength(4);
  });
});

describe('Stored data, on Back', () => {
  const [events, risks, fundamentals, valuation] = STORED_TABLES;
  const READ = '2026-12-12T00:00:00Z';
  // Example rows: two on Fri 11 Dec, three on the day before.
  const move = (i: number) => ({
    session_date: i < 2 ? '2026-12-11' : '2026-12-10', subject: `NAME${i}`, region: 'us', kind: 'name_move',
    direction: 'down', move_pct: -(10 + i), source_name: 'Example source', source_url: 'https://example.com/x', read_at: READ,
  });
  const tables: StoredTableData[] = [
    { spec: events!, rows: Array.from({ length: 5 }, (_, i) => move(i)), readAt: READ, unavailable: false },
    { spec: risks!, rows: [], readAt: null, unavailable: false },
    { spec: fundamentals!, rows: [], readAt: null, unavailable: false },
    { spec: valuation!, rows: [], readAt: null, unavailable: false },
  ];
  const page = <StoredDataView tables={tables} zone="UTC" />;
  const pick = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Stored tables' })).getByRole('button', { name }));

  beforeEach(() => {
    // A phone: an opened row is a view of its own.
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    startAt('/data');
  });

  it('keeps the table picked, and opens on the first when a link is followed to the page', () => {
    render(page);
    expect(pressed('Stored tables')).toBe('Market events');
    pick('Valuations');
    expect(kept()).toMatchObject({ 'data.table': 'valuation_metrics' });

    leaveAndComeBack(page);
    expect(pressed('Stored tables')).toBe('Valuations');

    cleanup();
    followALink();
    render(page);
    expect(pressed('Stored tables')).toBe('Market events');
  });

  it('keeps the older days opened, through a row opened on its own entry', async () => {
    render(page);
    expect(screen.queryByText('NAME4')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(screen.getByText('NAME4')).toBeTruthy();
    expect(kept()).toEqual({ 'data.older': true });

    const before = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: /NAME4/ }));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.search).toContain('row=');
    // The opened row's entry holds the choices beside what it names.
    expect(entry()).toMatchObject({ storedRow: expect.any(String), lyraKept: { 'data.older': true } });

    // Back from a page the row led to: the row is open again, and its own Back shows the list with the older days.
    leaveAndComeBack(page);
    expect(screen.queryByRole('group', { name: 'Stored tables' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Stored tables' })).toBeTruthy());
    expect(screen.getByText('NAME4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  });

  it('ignores a kept table that is not stored here', () => {
    window.history.replaceState({ lyraKept: { 'data.table': 'toString', 'data.older': 1 } }, '', '/data');
    render(page);
    expect(pressed('Stored tables')).toBe('Market events');
    expect(screen.queryByText('NAME4')).toBeNull();
  });
});
