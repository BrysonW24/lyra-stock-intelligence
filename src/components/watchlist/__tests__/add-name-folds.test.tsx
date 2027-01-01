// @vitest-environment jsdom
/** v4-11 and v4-12: with names on the list the add form is one row, and the list opens on the name nearest its level. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/watchlist' }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => false, createSupabaseBrowserClient: () => null }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

import { AddName } from '@/components/watchlist/AddName';
import { WatchlistHeading } from '@/components/watchlist/WatchlistIntro';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { demoDashboardData } from '@/lib/demo-data';
import { addLocalWatchItem, removeLocalWatchItem, WATCHLIST_EDIT_EVENT } from '@/lib/local-watchlist';
import { nearestFirst } from '@/lib/watchlist-rule';
import type { WatchlistRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

beforeEach(() => {
  installMemoryStorage();
  window.location.hash = '';
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false })));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
  vi.unstubAllGlobals();
});

const row = () => document.querySelector<HTMLButtonElement>('[data-add-name]');
const formShown = () => !document.getElementById('watch-rule-form')!.classList.contains('hidden');

describe('the add form', () => {
  it('is one row once there are names, and the row opens and shuts it', () => {
    render(<AddName names={3} />);
    expect(formShown()).toBe(false);
    expect(row()!.textContent).toBe('Add a name');
    expect(row()!.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row()!);
    expect(formShown()).toBe(true);
    expect(row()!.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(row()!);
    expect(formShown()).toBe(false);
  });

  it('is open with no row on an empty list, and a first name does not shut it', () => {
    const { rerender } = render(<AddName names={0} />);
    expect(row()).toBeNull();
    expect(formShown()).toBe(true);
    rerender(<AddName names={1} />);
    expect(formShown()).toBe(true);
  });

  it('stays open for a first name added after the last one was removed', () => {
    const { rerender } = render(<AddName names={1} />);
    expect(formShown()).toBe(false);
    rerender(<AddName names={0} />);
    rerender(<AddName names={1} />);
    expect(formShown()).toBe(true);
  });

  it('on this device folds by the saved list, and opens again when the last name goes', () => {
    addLocalWatchItem({ symbol: 'AMD' });
    render(<AddName />);
    expect(formShown()).toBe(false);
    act(() => removeLocalWatchItem('AMD'));
    expect(row()).toBeNull();
    expect(formShown()).toBe(true);
  });

  it('opens from Add in the head, which puts the reader in the Ticker box', () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { run(0); return 0; });
    render(<><WatchlistHeading /><AddName names={3} /></>);
    fireEvent.click(screen.getByRole('link', { name: 'Add a name' }));
    expect(formShown()).toBe(true);
    expect((document.activeElement as HTMLInputElement).name).toBe('symbol');
  });

  it('opens for a link that ends at the form', () => {
    window.location.hash = '#watch-rule';
    render(<AddName names={3} />);
    expect(formShown()).toBe(true);
  });

  it('opens on Edit level, with the name and its level in it', () => {
    render(<AddName names={3} />);
    act(() => void window.dispatchEvent(new CustomEvent(WATCHLIST_EDIT_EVENT, { detail: { symbol: 'AMD', targetBuyPrice: 460 } })));
    expect(formShown()).toBe(true);
    const level = document.querySelector<HTMLInputElement>('input[name="targetPrice"]')!;
    expect(level.value).toBe('460');
    expect(document.activeElement).toBe(level);
  });
});

const base = demoDashboardData.watchlist[0]!;
const name = (symbol: string, distanceToTarget: number | null, extra: Partial<WatchlistRow> = {}): WatchlistRow => ({
  ...base, symbol, companyName: `${symbol} Corp`, currentPrice: 100, levelUnchecked: false,
  targetBuyZone: distanceToTarget === null ? null : 90, distanceToTarget: distanceToTarget ?? Number.NaN, ...extra,
});
const symbols = (rows: ReadonlyArray<{ symbol: string }>) => rows.map(({ symbol }) => symbol);

describe('the order of the names', () => {
  it('puts the names near their level first, then the rest by how far the price is, then names with no level', () => {
    const saved = [name('NONE', null), name('FAR', 30), name('UNDER', -2), name('NEAR', 4), name('OTHER', null), name('NEARER', 1), name('SPLIT', 1, { levelUnchecked: true })];
    expect(symbols(nearestFirst(saved))).toEqual(['NEARER', 'NEAR', 'UNDER', 'FAR', 'NONE', 'OTHER', 'SPLIT']);
    expect(saved[0]!.symbol).toBe('NONE');
  });

  it('is the list the page draws, and it holds still once the reader has touched it', () => {
    const drawn = () => [...document.querySelectorAll('[data-watch-list] > li a[href^="/tickers/"]:first-of-type')].map((link) => link.getAttribute('href')!.slice(9)).filter((symbol, at, all) => all.indexOf(symbol) === at);
    const list = (rows: WatchlistRow[]) => <WatchTriggers rows={rows} signals={[]} soloMode={false} simple />;
    const { rerender } = render(list([name('FAR', 30), name('NEAR', 4)]));
    expect(drawn()).toEqual(['NEAR', 'FAR']);
    rerender(list([name('FAR', 1), name('NEAR', 4)]));
    expect(drawn()).toEqual(['FAR', 'NEAR']);
    fireEvent.pointerDown(document.querySelector('[data-watch-list] > li')!);
    rerender(list([name('FAR', 30), name('NEAR', 4), name('NEW', 2)]));
    expect(drawn()).toEqual(['FAR', 'NEAR', 'NEW']);
  });
});
