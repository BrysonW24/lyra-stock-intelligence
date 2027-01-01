// @vitest-environment jsdom
/** V4-066 / row 637: empty books open on useful, truthfully sourced context. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/charts', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/supabase/client', async (original) => ({ ...(await original<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true }));
// The book's chart and tiles read prices of their own (book-charts.test.tsx). Here they read nothing, so no test asks the network.
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(async () => null), forgetPortfolioFrame: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn(async () => null) }));
vi.mock('@/lib/request-holding-actions', async (original) => ({ ...(await original<typeof import('@/lib/request-holding-actions')>()), requestHoldingActions: vi.fn(async () => null) }));
vi.mock('@/lib/saved-sales-client', async (original) => ({ ...(await original<typeof import('@/lib/saved-sales-client')>()), readSales: vi.fn(async () => ({ state: 'failed' })) }));

import { ChartsView } from '@/components/charts/ChartsView';
import { ChartsTabs } from '@/components/charts/ChartsTabs';
import { demoDashboardData } from '@/lib/demo-data';
import { bareDollars } from '../../../../tests/setup/bare-dollars';

afterEach(cleanup);

describe('Charts first tab', () => {
  it('opens live Economy context for a signed-out hosted reader with no holdings, while keeping the honest book card available', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: [], watchlist: [] }} />);
    expect(screen.getByRole('button', { name: 'Economy' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: "Open Australia's economy" }).getAttribute('href')).toBe('/economy');
    expect(document.body.textContent).not.toContain('$0.00');
    fireEvent.click(screen.getByRole('button', { name: 'Your book' }));
    expect(screen.getByTestId('charts-empty-book')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add your first holding' })).toBeTruthy();
  });

  it('marks a demo book Example above its first figure, and marks no real book', () => {
    const { unmount } = render(<ChartsView data={{ ...demoDashboardData, mode: 'demo' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Your book' }));
    const mark = document.querySelector('[data-mark="example"]');
    // The book's value is the first figure; its gain follows.
    const [figure] = within(screen.getByRole('region', { name: 'Your book' })).getAllByText(/^(US|A)?\$/);
    expect(mark).toBeTruthy();
    expect(mark!.compareDocumentPosition(figure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase' }} />);
    expect(document.querySelector('[data-mark="example"]')).toBeNull();
  });

  it('opens Portfolio when there are holdings', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase' }} />);
    expect(screen.getByRole('button', { name: 'Your book' }).getAttribute('aria-pressed')).toBe('true');
    const book = screen.getByRole('region', { name: 'Your book' });
    expect(within(book).getByText('Composition')).toBeTruthy();
    expect(book.textContent).toContain('since you bought');
    expect(book.textContent).toMatch(/US\$[\d,]+\.\d\d/);
    expect(bareDollars(book)).toEqual([]);
    expect(screen.getByRole('region', { name: 'By sector' })).toBeTruthy();
    // The book's figures say when their prices are from, or at least what the gain is.
    expect(document.body.textContent).toMatch(/Yahoo Finance\. Gain is before tax\.|Gain is before tax, on prices from Yahoo Finance\./);
  });

  it("names each exchange's close when the prices are from different days, and the close the scores count to", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T23:00:00Z'));
    try {
      const [first, second] = demoDashboardData.portfolio;
      const held = (row: typeof first, symbol: string, priceBarDay: string) => ({ ...row!, symbol, priceBarDay, priceFinal: true, priceSessionDate: undefined });
      const scored = (symbol: string, scoredDay: string | null) => ({ ...demoDashboardData.signals[0]!, symbol, sample: undefined, score: 61, scoredDay });
      const words = (signals: ReturnType<typeof scored>[]) => {
        const { unmount } = render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', watchlist: [], portfolio: [held(first, 'NVDA', '2026-12-23'), held(second, 'BHP.AX', '2026-12-24')], signals }} />);
        const text = document.body.textContent!.replace(/\u00a0/g, ' ');
        // The scores' day is a line of its own, never part of the prices' line.
        expect(document.querySelector('[data-score-day]')?.textContent ?? '').toBe(text.match(/Scores: [^.]*\./)?.[0] ?? '');
        unmount();
        return text;
      };
      const dated = words([scored('NVDA', '2026-12-22')]);
      expect(dated).toMatch(/Prices: .*US Wednesday's close, ASX Thursday's close\. ?Gain is before tax\./);
      expect(dated).toContain("Scores: Lyra, Tuesday's close.");
      expect(words([scored('NVDA', null)])).toContain('Scores: Lyra, not every close was recorded.');
      expect(words([])).not.toContain('Scores: Lyra');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the marked sample Markets board only in the demo tour', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'demo', portfolio: [], watchlist: [] }} />);
    expect(screen.getByRole('button', { name: 'Markets' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText('Sample').length).toBeGreaterThan(0);
  });

  it('follows a device book becoming populated until the reader chooses a tab', () => {
    const { rerender } = render(<ChartsTabs portfolio={<p>My book</p>} pageMode="solo" defaultTab="Economy" />);
    expect(screen.getByRole('button', { name: 'Economy' }).getAttribute('aria-pressed')).toBe('true');
    rerender(<ChartsTabs portfolio={<p>My book</p>} pageMode="solo" defaultTab="Portfolio" />);
    expect(screen.getByRole('button', { name: 'Your book' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Commodities' }));
    rerender(<ChartsTabs portfolio={<p>My book</p>} pageMode="solo" defaultTab="Economy" />);
    expect(screen.getByRole('button', { name: 'Commodities' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Charts as chips and a failed-read notice', () => {
  it('lists Economy first, names the holdings tab Your book, and ends on the source line', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: [], watchlist: [] }} />);
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names.slice(0, 4)).toEqual(['Economy', 'Your book', 'Markets', 'Commodities']);
    expect(screen.queryByRole('button', { name: 'Portfolio' })).toBeNull();
    expect(screen.getByText(/Nothing is drawn here until it is real data/)).toBeTruthy();
  });

  it('says the page did not load, with Try again, when the hosted read failed', () => {
    render(<ChartsView data={{ ...demoDashboardData, mode: 'supabase', unavailable: true, portfolio: [], watchlist: [] }} />);
    expect(screen.getByText('This page did not load.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Economy' })).toBeNull();
    expect(screen.getByRole('link', { name: 'How it works' })).toBeTruthy();
  });
});
