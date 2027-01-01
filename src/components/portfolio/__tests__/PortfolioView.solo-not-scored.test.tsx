// @vitest-environment jsdom
/** Solo hand-added names are priced but not scored, and the screen says so (row 332). */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { HowLyraWorks } from '@/components/HowLyraWorks';
import { SOLO_NOT_SCORED_NOTE } from '@/lib/solo-not-scored';
import { addLocalHolding } from '@/lib/local-portfolio';
import type { DashboardData } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});
vi.mock('@/lib/use-split-history', () => {
  const read = () => ({ splits: [] });
  return { useSplitHistory: () => read };
});

beforeEach(() => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, account: false, owner: null, plans: [], actions: {} })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const solo = { portfolio: [], signals: [], mode: 'solo', generatedFrom: 'demo', latestRun: { timeframe: '1h' } } as unknown as DashboardData;

describe('Solo book, names that are not scored', () => {
  it('says plainly that a hand-added name is priced but not scored', async () => {
    addLocalHolding({ symbol: 'ZZZZ', quantity: 5, averageBuyPrice: 10 });
    const { container } = render(<PortfolioView data={solo} />);
    // The row says it one tap deeper, and the table in its signal column.
    await waitFor(() => expect(container.querySelector('[data-view="list"] > li')?.textContent).toContain('priced, not scored'));
    expect(screen.getAllByText(/not scanned, price only/i).length).toBeGreaterThan(0);
    // Why, and how often the scan runs, are said once on How it works, where the line under the list leads.
    expect(container.querySelector('[data-portfolio-source] a')?.getAttribute('href')).toBe('/account/how-it-works#watchlist-portfolio');
    const page = render(<HowLyraWorks />).container;
    expect(page.querySelector('#watchlist-portfolio')?.textContent).toContain(SOLO_NOT_SCORED_NOTE);
    expect(page.querySelector('#pipeline')?.textContent).toMatch(/The scan runs about twice an hour; the score shown is recomputed on daily bars, and alerts use the bars the scan stored\./);
    expect(container.textContent).not.toMatch(/stays on this device|never see|cannot score/i);
  });

  const listed = (patch: object = {}) => ({ ...solo, tickers: [{ symbol: 'DBX', isActive: true }], ...patch }) as unknown as DashboardData;

  it('a listed name its own page scores is never said to have no score, and has the way to it', async () => {
    addLocalHolding({ symbol: 'DBX', quantity: 5, averageBuyPrice: 10 });
    const { container } = render(<PortfolioView data={listed()} />);
    await waitFor(() => expect(container.querySelector('[data-view="list"] > li')?.textContent).toContain('Open DBX for its score.'));
    fireEvent.click(screen.getByRole('button', { name: 'DBX details' }));
    expect(container.textContent).not.toMatch(/does not scan DBX|no score to open|priced, not scored|not scanned, price only/i);
    expect(screen.getAllByRole('link', { name: 'Open DBX' })[0]!.getAttribute('href')).toBe('/tickers/DBX');
  });

  it.each([
    ['not on the list', { tickers: [] }],
    ['retired from the list', { tickers: [{ symbol: 'DBX', isActive: false }] }],
    ['retired by the scan', { retiredSymbols: ['DBX'] }],
    // The main site's scan is the whole answer: a name with no row there has no score on its page either.
    ['a visitor to the main site holds', { mode: 'supabase', generatedFrom: 'supabase', lookAround: true }],
  ])('promises no score for a name %s', async (_, patch) => {
    addLocalHolding({ symbol: 'DBX', quantity: 5, averageBuyPrice: 10 });
    const { container } = render(<PortfolioView data={listed(patch)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'DBX details' }));
    expect(container.textContent).toContain('Lyra does not scan DBX yet, so it has no score to open.');
    expect(container.textContent).not.toContain('Open DBX for its score.');
    expect(screen.queryByRole('link', { name: 'Open DBX' })).toBeNull();
  });

  it('says nothing when the book is empty', () => {
    const { container } = render(<PortfolioView data={solo} />);
    expect(container.textContent).not.toMatch(/not scored/);
  });
});
