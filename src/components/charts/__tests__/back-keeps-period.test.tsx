// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on Charts' Your book tab: the one period for the tab stays with the page's entry
 * in the browser's history, so Back from a holding's page finds the chart and every tile on the period left. Here
 * "Back" is the page mounted again on the same entry, and "a link" is a new entry, as in back-keeps-choice.test.tsx.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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

// Example closes for one example holding.
const DAYS = ['2026-01-02', '2026-01-05', '2026-06-01', '2026-11-27', '2026-12-02', '2026-12-03', '2026-12-04'];
const on = (closes: number[]) => ({ dates: DAYS, closes });
const book = [{ symbol: 'TSTA', quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, currency: 'USD', purchaseDate: '2026-01-05' } as PortfolioHolding];
const page = <ChartsView data={{ ...demoDashboardData, mode: 'supabase', portfolio: book, watchlist: [] }} />;

beforeEach(() => {
  vi.mocked(requestPortfolioFrame).mockResolvedValue({ audPerUsd: 1.5, rateSession: '2026-12-04', indices: { USD: on([98, 100, 110, 117, 118, 119, 120]), AUD: null } } as Awaited<ReturnType<typeof requestPortfolioFrame>>);
  vi.mocked(requestHoldingCloses).mockResolvedValue({ TSTA: on([95, 100, 130, 144, 146, 148, 150]) } as Awaited<ReturnType<typeof requestHoldingCloses>>);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const chosen = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';
const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;

it('is on the period left, on Back, and on the book\u2019s own for a reader who follows a link', async () => {
  render(page);
  await screen.findByRole('list', { name: 'A small chart for each holding' });
  expect(chosen('Since bought')).toBe(true);
  expect(kept()).toBeUndefined();
  fireEvent.click(screen.getByRole('radio', { name: '1W' }));
  expect(kept()).toEqual({ 'charts.period': '1W' });

  // Leaves for a holding's page and comes Back to the same entry.
  cleanup();
  render(page);
  expect(chosen('1W')).toBe(true);

  // A link to Charts is a new entry, with only what Next puts there.
  cleanup();
  window.history.pushState({ __NA: true }, '', window.location.href);
  render(page);
  expect(chosen('Since bought')).toBe(true);
});

it('ignores a kept period the chart does not offer', () => {
  window.history.replaceState({ lyraKept: { 'charts.period': '10Y' } }, '', window.location.href);
  render(page);
  expect(chosen('Since bought')).toBe(true);
});
