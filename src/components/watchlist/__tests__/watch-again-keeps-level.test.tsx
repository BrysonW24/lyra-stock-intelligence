// @vitest-environment jsdom
/** Look around and Solo: a watched name added again keeps the level, score and note already saved for it. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/request-quote', () => ({ requestTickerLookup: async () => Response.json({ valid: true, symbol: 'NVDA', price: 100 }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const accounts = vi.hoisted(() => ({ exist: false }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => accounts.exist }));
vi.mock('@/lib/next-best-actions', () => ({
  computeNextBestActions: () => [{ id: 'a1', priority: 1, kind: 'watch', tone: 'info', title: 'Watch NVDA', detail: '', symbol: 'NVDA', cta: { label: 'Add NVDA', addWatchlist: true } }],
}));

import { NextBestActions } from '@/components/NextBestActions';
import { AddWatchRuleForm } from '@/components/watchlist/AddWatchRuleForm';
import { addLocalWatchItem, loadLocalWatchlist, saveLocalWatchlist, WATCHLIST_EDIT_EVENT } from '@/lib/local-watchlist';
import { createInitialOnboardingState } from '@/lib/onboarding';
import { saveOnboardingBeat } from '@/lib/onboarding-beat';

const SAVED = { symbol: 'NVDA', targetBuyPrice: 130, targetSignalScore: 70, notes: 'chips', levelSetAt: '2026-11-02T00:00:00.000Z' };
const LIST = [SAVED, { symbol: 'AMD' }];

beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  saveLocalWatchlist(LIST);
});
afterEach(() => {
  cleanup();
  accounts.exist = false;
  document.cookie = 'lyra_demo=; path=/; max-age=0';
});

const box = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const nvda = () => loadLocalWatchlist().find((item) => item.symbol === 'NVDA');
function add(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) fireEvent.change(box(name), { target: { value } });
  fireEvent.submit(document.querySelector('form')!);
}

describe.each([['Solo', false], ['Look around', true]])('the add line on %s', (_place, onTour) => {
  beforeEach(() => {
    accounts.exist = onTour;
    if (onTour) document.cookie = 'lyra_demo=1; path=/';
    render(<AddWatchRuleForm onTour={onTour} />);
  });

  it('changes nothing when only the name is typed again, and says so', async () => {
    add({ symbol: 'nvda' });
    expect(await screen.findByText('NVDA is already on your watchlist, so nothing was changed.')).toBeTruthy();
    expect(loadLocalWatchlist()).toEqual(LIST);
  });

  it('takes a new level, and keeps the score and the note', async () => {
    add({ symbol: 'NVDA', targetPrice: '120' });
    expect(await screen.findByText(/Replaced your earlier rule for NVDA/)).toBeTruthy();
    expect(nvda()).toMatchObject({ targetBuyPrice: 120, targetSignalScore: 70, notes: 'chips' });
    expect(nvda()!.levelSetAt).not.toBe(SAVED.levelSetAt);
  });

  it('takes a new score, and keeps the level with the day it was set', async () => {
    add({ symbol: 'NVDA', targetSignalScore: '65' });
    expect(await screen.findByText(/Replaced your earlier rule for NVDA/)).toBeTruthy();
    expect(nvda()).toEqual({ ...SAVED, targetSignalScore: 65 });
  });

  it('still clears a level that Edit showed and the reader emptied', async () => {
    act(() => { window.dispatchEvent(new CustomEvent(WATCHLIST_EDIT_EVENT, { detail: SAVED })); });
    expect(box('targetPrice').value).toBe('130');
    add({ targetPrice: '' });
    await waitFor(() => expect(nvda()).toEqual({ symbol: 'NVDA', targetSignalScore: 70, notes: 'chips' }));
  });
});

describe('a suggested name, added with one tap', () => {
  const tap = () => {
    render(<NextBestActions signals={[]} portfolio={[]} watchlist={[]} />);
    fireEvent.click(screen.getByText('Add NVDA'));
    return screen.findByText('Added to watchlist');
  };

  it('keeps the rule of a name already watched, and offers no Undo that would remove it', async () => {
    await tap();
    expect(loadLocalWatchlist()).toEqual(LIST);
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('offers Undo for a name it put on the list, and Undo takes it off again', async () => {
    saveLocalWatchlist([{ symbol: 'AMD' }]);
    await tap();
    expect(nvda()).toBeTruthy();
    fireEvent.click(screen.getByText('Undo'));
    expect(loadLocalWatchlist()).toEqual([{ symbol: 'AMD' }]);
  });
});

it('a ticker typed in setup\'s markets step adds a new name and leaves a watched one alone', async () => {
  const state = createInitialOnboardingState('full_setup');
  await saveOnboardingBeat('markets', { ...state, marketUniverse: { ...state.marketUniverse!, customTickers: ['nvda', 'MSFT'] } }, { localMode: true, demoTour: false, added: new Set() });
  expect(loadLocalWatchlist()).toEqual([...LIST, { symbol: 'MSFT' }]);
});

it('a note added to a name whose level has no day saved leaves the level undated', () => {
  window.localStorage.setItem('lyra.watchlist.items', JSON.stringify([{ symbol: 'NVDA', targetBuyPrice: 130 }]));
  addLocalWatchItem({ symbol: 'NVDA', notes: 'chips' });
  expect(nvda()).toEqual({ symbol: 'NVDA', targetBuyPrice: 130, notes: 'chips' });
});
