// @vitest-environment jsdom
/**
 * The Your book tab of /charts as explore-charts-v3.html frame 2 draws it: the holdings against the S&P 500, then
 * a small chart for each holding in its own colour. They are Portfolio's own two cards on one period.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/charts', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/supabase/client', async (original) => ({ ...(await original<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(), forgetPortfolioFrame: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn() }));
vi.mock('@/lib/request-holding-actions', async (original) => ({
  ...(await original<typeof import('@/lib/request-holding-actions')>()),
  requestHoldingActions: vi.fn(async () => null),
}));
vi.mock('@/lib/saved-sales-client', async (original) => ({
  ...(await original<typeof import('@/lib/saved-sales-client')>()),
  readSales: vi.fn(async () => ({ state: 'ready', sales: [] })),
}));

import { ChartsView } from '@/components/charts/ChartsView';
import { demoDashboardData } from '@/lib/demo-data';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

const DAYS = ['2026-01-02', '2026-01-05', '2026-06-01', '2026-11-27', '2026-12-02', '2026-12-03', '2026-12-04'];
const on = (closes: number[]) => ({ dates: DAYS, closes });
const held = (patch: Partial<PortfolioHolding>): PortfolioHolding =>
  ({ symbol: 'NVDA', quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, currency: 'USD', purchaseDate: '2026-01-05', ...patch }) as PortfolioHolding;
const book = [held({}), held({ symbol: 'CBA.AX', currency: 'AUD', currentPrice: 108, marketValue: 1080 })];

beforeEach(() => {
  vi.mocked(requestPortfolioFrame).mockResolvedValue({ audPerUsd: 1.5, rateSession: '2026-12-04', indices: { USD: on([98, 100, 110, 117, 118, 119, 120]), AUD: null } } as Awaited<ReturnType<typeof requestPortfolioFrame>>);
  vi.mocked(requestHoldingCloses).mockResolvedValue({ NVDA: on([95, 100, 130, 144, 146, 148, 150]), 'CBA.AX': on([95, 100, 104, 105, 106, 107, 108]) } as Awaited<ReturnType<typeof requestHoldingCloses>>);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const tiles = async () => within(await screen.findByRole('list', { name: 'A small chart for each holding' })).getAllByRole('listitem');

describe('Your book on Charts', () => {
  it('leads with the holdings against the S&P 500, then a small chart for each holding', async () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: book, watchlist: [] }} />);
    expect(screen.getByRole('button', { name: 'Your book' }).getAttribute('aria-pressed')).toBe('true');
    expect((await tiles()).map((tile) => tile.textContent)).toEqual([expect.stringContaining('NVDA+50.0%'), expect.stringContaining('CBA.AX+8.0%')]);
    // The chart comes first, then the tiles, then what the tab drew before: nothing is taken away.
    const charts = document.querySelector('[data-book-charts]')!;
    expect(within(charts as HTMLElement).getByRole('radiogroup', { name: 'Period' })).toBeTruthy();
    const value = screen.getByRole('region', { name: 'Your book' });
    expect(charts.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(value).getByText('Composition')).toBeTruthy();
    // From 1280 the chart sits beside the tiles.
    expect(charts.className).toContain('xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]');
  });

  it('has one period for the tab: the chart\u2019s switch sets every tile\u2019s line', async () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: book, watchlist: [] }} />);
    const card = await screen.findByRole('region', { name: 'Your holdings' });
    await tiles();
    expect(card.textContent).toContain('Since you bought, to Fri 4 Dec.');
    fireEvent.click(screen.getByRole('radio', { name: '1W' }));
    await vi.waitFor(() => expect(card.textContent).toContain('Over 1 week, to Fri 4 Dec.'));
    // From the close of 27 November: 144 to 150, and 105 to 108.
    expect((await tiles()).map((tile) => tile.textContent)).toEqual([expect.stringContaining('NVDA+4.2%'), expect.stringContaining('CBA.AX+2.9%')]);
  });

  it('opens a holding\u2019s page only where the scan carries the name', async () => {
    const scanned = demoDashboardData.signals[0]!.symbol;
    vi.mocked(requestHoldingCloses).mockResolvedValue({ [scanned]: on([95, 100, 130, 144, 146, 148, 150]), ZZZZ: on([95, 100, 104, 105, 106, 107, 108]) } as Awaited<ReturnType<typeof requestHoldingCloses>>);
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: [held({ symbol: scanned }), held({ symbol: 'ZZZZ' })], watchlist: [] }} />);
    const [first, second] = await tiles();
    expect(within(first!).getByRole('link').getAttribute('href')).toBe(`/tickers/${scanned}`);
    expect(within(second!).queryByRole('link')).toBeNull();
  });

  it('draws neither card for an empty book', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: [], watchlist: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Your book' }));
    expect(screen.getByTestId('charts-empty-book')).toBeTruthy();
    expect(document.querySelector('[data-book-charts]')).toBeNull();
    expect(requestHoldingCloses).not.toHaveBeenCalled();
  });
});
