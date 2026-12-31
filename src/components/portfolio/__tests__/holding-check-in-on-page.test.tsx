// @vitest-environment jsdom
/** The check-in opens from a holding over Portfolio at the same address, Back returns one step, and Home can lead straight to it. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { handOver } from '@/lib/hand-over';
import type { DashboardData } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/components/portfolio/AddHoldingForm', () => ({ AddHoldingForm: () => null }));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});
vi.mock('@/lib/use-split-history', () => {
  const read = () => ({ splits: [] });
  return { useSplitHistory: () => read };
});

const holding = {
  id: 'lot-nvda', symbol: 'NVDA', quantity: 20, averagePrice: 100, currentPrice: 120, marketValue: 2400, unrealisedPnl: 400,
  unrealisedPnlPercent: 20, portfolioWeight: 25, signalScore: 55, scoreDelta: -16, signalStatus: 'no_signal',
  actionState: 'hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
};
const other = { ...holding, id: 'lot-amd', symbol: 'AMD', portfolioWeight: 75 };
const book = (over: Record<string, unknown> = {}) => ({
  generatedFrom: 'supabase', mode: 'supabase', portfolio: [{ ...holding, ...over }, other],
  signals: [{ symbol: 'NVDA', companyName: 'NVIDIA', priceChange1d: 2, sample: false }], latestRun: { timeframe: '1h' },
}) as unknown as DashboardData;

const screenOf = (width: 'phone' | 'laptop') =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === (width === 'phone' ? '(max-width: 639px)' : '(min-width: 1280px)'), addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(() => {
  screenOf('phone');
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(
    String(url) === '/api/account/check-ins' ? { ok: true, checkIns: [] }
      : String(url) === '/api/trades' ? { ok: true, logs: [] }
      : { ok: true, account: false, owner: null, plans: [], actions: {} },
  )));
  window.history.replaceState(null, '', '/portfolio');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const checkIn = (symbol = 'NVDA') => document.querySelector(`[data-check-in-page="${symbol}"]`);
const holdingPage = () => document.querySelector('[data-holding-page="NVDA"]') as HTMLElement | null;
const list = () => document.querySelector('[data-view="list"]');
const way = () => screen.getByRole('button', { name: 'How confident are you in NVDA today?' });
const back = () => fireEvent.click(within(checkIn() as HTMLElement).getByRole('button', { name: 'Back' }));

describe('the check-in over Portfolio', () => {
  it('opens from the holding on a phone, and Back goes to the holding, then to its row in the list', async () => {
    render(<PortfolioView data={book()} />);
    fireEvent.click(screen.getByRole('button', { name: 'NVDA details' }));
    fireEvent.click(within(holdingPage()!).getByRole('button', { name: 'How confident are you in NVDA today?' }));
    expect(checkIn()).not.toBeNull();
    expect(holdingPage()).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'NVIDIA' })).toBe(document.activeElement);
    expect(await screen.findByRole('heading', { name: 'How confident are you in NVDA today?' })).toBeTruthy();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/portfolio');

    back();
    await waitFor(() => expect(holdingPage()).not.toBeNull());
    expect(checkIn()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Portfolio' }));
    await waitFor(() => expect(list()).not.toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'NVDA details' }));
  });

  it('opens from the opened row on a laptop, over the list, which is put away and not thrown away', async () => {
    screenOf('laptop');
    render(<PortfolioView data={book()} />);
    fireEvent.click(screen.getByRole('button', { name: 'NVDA details' }));
    const rows = list()!;
    fireEvent.click(way());
    expect(checkIn()).not.toBeNull();
    expect(rows.isConnected).toBe(true);
    expect(rows.closest('[hidden]')).not.toBeNull();
    back();
    await waitFor(() => expect(checkIn()).toBeNull());
    expect(rows.closest('[hidden]')).toBeNull();
    expect(document.activeElement).toBe(way());
  });

  it('opens by itself on the holding Home asked about, once, and Back is the list', async () => {
    handOver('check-in', 'NVDA');
    render(<PortfolioView data={book()} />);
    await waitFor(() => expect(checkIn()).not.toBeNull());
    expect(window.location.href).not.toContain('NVDA');
    back();
    await waitFor(() => expect(checkIn()).toBeNull());
    expect(list()!.closest('[hidden]')).toBeNull();
    cleanup();
    render(<PortfolioView data={book()} />);
    expect(checkIn()).toBeNull();
  });

  it('is not offered on a company that has stopped trading, nor opened for one that is not held', () => {
    handOver('check-in', 'TSLA');
    render(<PortfolioView data={book({ retired: true })} />);
    expect(checkIn('TSLA')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'NVDA details' }));
    expect(screen.queryByRole('button', { name: 'How confident are you in NVDA today?' })).toBeNull();
  });
});
