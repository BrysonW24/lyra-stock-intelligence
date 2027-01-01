// @vitest-environment jsdom
/** When the "Index fund or stocks" page asks for what it draws. Made-up names and figures. */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIndexOrStocks } from '@/components/portfolio/use-index-or-stocks';
import { saveLocalHoldings } from '@/lib/local-portfolio';
import type { LocalQuotes } from '@/lib/local-dashboard';
import type { DashboardData } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const seen = vi.hoisted(() => ({ quotes: {} as Record<string, unknown>, closes: vi.fn(), actions: vi.fn(), frame: vi.fn() }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => seen.quotes }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: seen.closes }));
vi.mock('@/lib/request-holding-actions', async (real) => ({ ...(await real<object>()), requestHoldingActions: seen.actions }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: seen.frame, forgetPortfolioFrame: () => {} }));

const DATA = { mode: 'solo', signals: [], portfolio: [] } as unknown as DashboardData;
const PRICED = { UPPP: { price: 150, currency: 'USD', asOf: '2026-12-22T21:00:00Z', splitsRead: 'ok' } } as unknown as LocalQuotes;

beforeEach(() => {
  installMemoryStorage();
  vi.useFakeTimers();
  seen.quotes = {};
  for (const read of [seen.closes, seen.actions, seen.frame]) read.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks for past closes while today's prices are still coming, once, and draws nothing until both are here", async () => {
  saveLocalHoldings([{ symbol: 'UPPP', quantity: 10, averageBuyPrice: 100, purchaseDate: '2025-02-10' }]);
  const page = renderHook(() => useIndexOrStocks(DATA));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(seen.closes.mock.calls).toEqual([['UPPP', '5y']]);
  expect(page.result.current.page).toBeNull();

  seen.quotes = PRICED;
  page.rerender();
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(page.result.current.page).not.toBeNull();
  expect(seen.closes).toHaveBeenCalledTimes(1);
});

it('still goes on without prices that never come', async () => {
  saveLocalHoldings([{ symbol: 'UPPP', quantity: 10, averageBuyPrice: 100, purchaseDate: '2025-02-10' }]);
  const page = renderHook(() => useIndexOrStocks(DATA));
  await act(async () => { await vi.advanceTimersByTimeAsync(7_900); });
  expect(page.result.current.page).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(page.result.current.page).not.toBeNull();
});
