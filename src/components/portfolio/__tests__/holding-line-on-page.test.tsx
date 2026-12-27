// @vitest-environment jsdom
/**
 * portfolio-holding-v3.html on Portfolio itself: the share's line sits under the worth on a phone's holding page and
 * inside the opened row on a laptop, and a plan with one level draws how far the price is from it.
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
const book = {
  generatedFrom: 'supabase', mode: 'supabase', portfolio: [holding],
  signals: [{ symbol: 'NVDA', companyName: 'NVIDIA', priceChange1d: 2, sample: false }], latestRun: { timeframe: '1h' },
} as unknown as DashboardData;

let phone = false;
beforeEach(() => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 639px)', addEventListener: () => {}, removeEventListener: () => {} }));
  // The daily prices are not answered here: the line says so in words, which is all these tests need of it.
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

describe("a holding's line on a phone", () => {
  it('sits under the worth in the same card, and over the figures, with its own period switch', async () => {
    phone = true;
    render(<PortfolioView data={book} />);
    fireEvent.click(row());
    const page = document.querySelector('[data-holding-page="NVDA"]') as HTMLElement;
    const line = page.querySelector('[data-holding-line="NVDA"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(line.closest('[data-holding-worth]')!.textContent).toMatch(/^Worth/);
    expect(within(line).getByRole('radiogroup', { name: 'Period for NVDA' })).toBeTruthy();
    const words = page.textContent!;
    const places = ['Worth', 'Since bought', 'You hold'].map((part) => words.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(await within(line).findByText('The daily prices could not be read just now.')).toBeTruthy();
  });

  it('draws how far the price is from the level of a plan, under the plan row', async () => {
    phone = true;
    window.localStorage.setItem('lyra.holding.plans', JSON.stringify([{ symbol: 'NVDA', reason: 'chips', level: 90, reviewDate: null }]));
    render(<PortfolioView data={book} />);
    fireEvent.click(row());
    // The plan is read after the page opens, so the bar is looked for on the page as it stands then.
    const bar = () => document.querySelector('[data-holding-page="NVDA"] [data-level-gap]');
    await waitFor(() => expect(bar()).toBeTruthy());
    const gap = bar()!.textContent!;
    for (const part of ['Now, above your level by', 'US$30.00', 'US$90 level', 'US$120.00 now']) expect(gap).toContain(part);
    expect(within(bar() as HTMLElement).getByRole('img', { name: 'NVDA at US$120.00 is US$30.00 above your level of US$90' })).toBeTruthy();
  });

  it('draws no bar for a holding with no plan', async () => {
    phone = true;
    render(<PortfolioView data={book} />);
    fireEvent.click(row());
    const page = document.querySelector('[data-holding-page="NVDA"]') as HTMLElement;
    await within(page).findByRole('button', { name: 'Add plan for NVDA' });
    expect(page.querySelector('[data-level-gap]')).toBeNull();
  });
});

describe("a holding's line on a laptop", () => {
  it('is not there, and asks for nothing, until its row is opened', async () => {
    const { container } = render(<PortfolioView data={book} />);
    expect(container.querySelector('[data-holding-line]')).toBeNull();
    fireEvent.click(row());
    const line = container.querySelector('[data-holding-line="NVDA"]') as HTMLElement;
    expect(line).toBeTruthy();
    // In the opened area itself, so it opens and closes with the row.
    expect(document.getElementById(row().getAttribute('aria-controls')!)!.contains(line)).toBe(true);
    expect(await within(line).findByText('The daily prices could not be read just now.')).toBeTruthy();
  });

  it('draws the bar to the plan level in the opened row, and says the level once', async () => {
    window.localStorage.setItem('lyra.holding.plans', JSON.stringify([{ symbol: 'NVDA', reason: 'chips', level: 90, reviewDate: null }]));
    render(<PortfolioView data={book} />);
    await waitFor(() => expect(document.querySelector('[data-level-gap]')).toBeTruthy());
    fireEvent.click(row());
    const opened = document.getElementById(row().getAttribute('aria-controls')!)!;
    const words = opened.textContent!;
    expect(words.indexOf('Now, above your level by')).toBeGreaterThan(words.indexOf('Your plan'));
    expect(words).not.toContain('Above your level of');
    expect(opened.querySelector('[data-level-gap]')!.textContent).toContain('US$30.00');
  });
});
