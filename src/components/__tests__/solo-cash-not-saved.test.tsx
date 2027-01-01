// @vitest-environment jsdom
/** Solo's Home: a cash balance never saved is not a saved 0, and a total that leaves a holding out has no cash share. */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Input = { cashAvailable?: number | null; equity?: number | null };
const at = vi.hoisted(() => ({ cash: null as number | null, seen: [] as { cashAvailable?: number | null; equity?: number | null }[] }));
vi.mock('@/lib/onboarding-summary', async (original) => ({
  ...(await original<typeof import('@/lib/onboarding-summary')>()),
  loadOnboardingSummary: () => ({ onboarded: true, tradedBefore: 'yes', portfolioCount: 1, watchlistCount: 0, capital: { baseCurrency: 'USD', cashAvailable: at.cash } }),
}));
vi.mock('@/lib/portfolio-actions', async (original) => {
  const real = await original<typeof import('@/lib/portfolio-actions')>();
  return { ...real, computePortfolioActions: (input: Parameters<typeof real.computePortfolioActions>[0]) => (at.seen.push(input), real.computePortfolioActions(input)) };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }));

import { SoloCommandLayout } from '@/components/SoloCommandLayout';
import { demoDashboardData } from '@/lib/demo-data';
import { buildSoloMarketDashboard } from '@/lib/local-dashboard';
import { addLocalHolding } from '@/lib/local-portfolio';

const symbol = demoDashboardData.signals[0].symbol;
function home() {
  const props = { sourceData: buildSoloMarketDashboard(demoDashboardData, demoDashboardData.signals), market: {}, sections: [{ id: 'goal-cockpit', title: 'goal-cockpit', node: null }] } as unknown as Parameters<typeof SoloCommandLayout>[0];
  return render(<SoloCommandLayout {...props} />).container;
}
const last = (): Input => at.seen.at(-1)!;

beforeEach(() => {
  Object.assign(at, { cash: null, seen: [] });
  const stored = new Map<string, string>([['lyra.commandLayout.v2', JSON.stringify({ order: ['goal-cockpit'], hidden: [], seen: ['goal-cockpit'] })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  const history = { [symbol]: { currency: 'USD', dividends: [], splits: [], closes: {}, readAt: '2026-12-07T00:00:00Z' } };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ actions: history })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Solo Home and cash', () => {
  it('says the total is shares only when no cash balance was saved, and not when it is a saved 0', async () => {
    addLocalHolding({ symbol, quantity: 2, averageBuyPrice: 100 });
    const shown = home();
    await waitFor(() => expect(shown.textContent).toMatch(/Shares only\.\s*No cash balance saved\./));
    cleanup();
    at.cash = 0;
    const zero = home();
    await waitFor(() => expect(zero.textContent).toContain('in your book'));
    expect(zero.textContent).not.toContain('No cash balance saved.');
  });

  it('gives no cash share when a holding is left out of the total', async () => {
    at.cash = 5_000;
    addLocalHolding({ symbol, quantity: 2, averageBuyPrice: 100 });
    addLocalHolding({ symbol: 'ZZQX', quantity: 2, averageBuyPrice: 100 });
    home();
    await waitFor(() => expect(last()).toMatchObject({ cashAvailable: null, equity: null }));
  });
});
