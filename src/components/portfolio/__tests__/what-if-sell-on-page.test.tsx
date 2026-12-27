// @vitest-environment jsdom
/**
 * holding-what-if-sell-v3.html on Portfolio itself: an opened holding has one row that leads to "What if you sold
 * some?", a page of its own over the list at any width. Back is one step: to the holding's page on a phone, to the
 * list on a laptop, which is found as it was left.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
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
  unrealisedPnlPercent: 20, portfolioWeight: 100, signalScore: 55, scoreDelta: 0, signalStatus: 'no_signal',
  actionState: 'hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
};
const bookOf = (patch: Record<string, unknown> = {}) => ({
  generatedFrom: 'supabase', mode: 'supabase', portfolio: [{ ...holding, ...patch }],
  signals: [{ symbol: 'NVDA', companyName: 'NVIDIA', priceChange1d: 2, sample: false }], latestRun: { timeframe: '1h' },
}) as unknown as DashboardData;

let phone = false;
beforeEach(() => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 639px)', addEventListener: () => {}, removeEventListener: () => {} }));
  // The year's prices and the exchange rate are not answered here: the page says so in words, and its sum needs neither.
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(
    String(url) === '/api/trades' ? { ok: true, logs: [] } : { ok: true, account: false, owner: null, plans: [], actions: {} },
  )));
  window.history.replaceState(null, '', '/portfolio');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  phone = false;
});

const row = () => screen.getByRole('button', { name: 'NVDA details' });
const holdingPage = () => document.querySelector('[data-holding-page="NVDA"]') as HTMLElement | null;
const whatIf = () => document.querySelector('[data-what-if-sell="NVDA"]') as HTMLElement | null;
const wayIn = (inside: HTMLElement) => within(inside).getByRole('button', { name: 'What if you sold some NVDA' });

describe('what-if on a phone', () => {
  it('is one row on the holding’s page, under the plan and over More', () => {
    phone = true;
    render(<PortfolioView data={bookOf()} />);
    fireEvent.click(row());
    const page = holdingPage()!;
    expect(page.querySelector('[data-what-if-row="NVDA"]')).toBeTruthy();
    const words = page.textContent!;
    const places = ['Your plan', 'What if you sold some?', 'MoreLog a trade'].map((part) => words.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('opens over the holding’s page with the sum worked out, and Back is one step to that page', async () => {
    phone = true;
    render(<PortfolioView data={bookOf()} />);
    fireEvent.click(row());
    fireEvent.click(wayIn(holdingPage()!));

    const page = whatIf()!;
    expect(page).toBeTruthy();
    expect(holdingPage()).toBeNull();
    expect(within(page).getByText('4 of your shares, at US$120.00')).toBeTruthy();
    expect(within(page).getByText('Freed').nextElementSibling!.textContent).toBe('US$480');
    expect(within(page).getByText('Gain, before tax').nextElementSibling!.textContent).toBe('US$80');
    expect(document.activeElement).toBe(within(page).getByRole('heading', { level: 1 }));

    fireEvent.click(within(page).getByRole('button', { name: 'Back to NVDA' }));
    await waitFor(() => expect(holdingPage()).toBeTruthy());
    expect(whatIf()).toBeNull();

    // The phone's own Back from there is the list, with the keyboard on the row that was opened first.
    window.history.back();
    await waitFor(() => expect(holdingPage()).toBeNull());
    expect(document.activeElement).toBe(row());
  });
});

describe('what-if on a laptop', () => {
  it('is a row inside the opened holding', () => {
    render(<PortfolioView data={bookOf()} />);
    fireEvent.click(row());
    const opened = document.getElementById(row().getAttribute('aria-controls')!)!;
    expect(opened.querySelector('[data-what-if-row="NVDA"]')).toBeTruthy();
    expect(wayIn(opened)).toBeTruthy();
  });

  it('opens over the list, and Back finds the list as it was left with the keyboard on the row', async () => {
    render(<PortfolioView data={bookOf()} />);
    fireEvent.click(row());
    const button = wayIn(document.getElementById(row().getAttribute('aria-controls')!)!);
    fireEvent.click(button);

    const page = whatIf()!;
    expect(page).toBeTruthy();
    expect(within(page).getByText('4 of your shares, at US$120.00')).toBeTruthy();
    // The list is kept under it, out of sight and out of reach.
    expect(screen.queryByRole('button', { name: 'NVDA details' })).toBeNull();

    fireEvent.click(within(page).getByRole('button', { name: 'Back to Portfolio' }));
    await waitFor(() => expect(whatIf()).toBeNull());
    const opened = document.getElementById(row().getAttribute('aria-controls')!)!;
    expect(opened.contains(button)).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('has no way in for a holding that is no longer covered', () => {
    const { container } = render(<PortfolioView data={bookOf({ retired: true })} />);
    expect(container.querySelector('[data-what-if-row]')).toBeNull();
  });
});
