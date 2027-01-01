// @vitest-environment jsdom
/** Portfolio's way to All changes, the only place a removed holding can be looked up: there with nothing held and no sale saved. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import type { DashboardData } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => '/portfolio' }));
vi.mock('@/lib/use-solo-quotes', () => {
  // The hook keeps the same snapshot until prices change. A fresh object retriggers the book effect.
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});

const account = { generatedFrom: 'supabase', mode: 'supabase', portfolio: [], signals: [], latestRun: { timeframe: '1h' } };
const parcel = {
  symbol: 'TST1', currency: 'USD', shares: 10, sharesToday: 10, boughtOn: '2026-01-05', cost: 1000, soldOn: '2026-06-01', worth: 1250, atAverage: true,
  tax: { twelveMonthsOn: '2027-01-05', heldOverTwelveMonths: false, taxYear: '2025-26' },
};
let parcels: unknown[];

beforeEach(() => {
  installMemoryStorage();
  parcels = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    String(url) === '/api/portfolio/sold'
      ? new Response(JSON.stringify({ ok: true, sold: { parcels, leftOut: [], kept: {} } }))
      : new Response(JSON.stringify({ ok: false }), { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async (over: object = {}) => {
  render(<PortfolioView data={{ ...account, ...over } as unknown as DashboardData} />);
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
};
const ways = () => screen.queryAllByRole('link', { name: /All changes/ }).map((link) => link.getAttribute('href'));

describe('with nothing held', () => {
  it('is there when no sale was ever saved', async () => {
    await open();
    expect(screen.queryByText('Look closer')).toBeNull();
    expect(ways()).toEqual(['/portfolio/history']);
  });

  it('is there once, beside the return on shares sold', async () => {
    parcels = [parcel];
    await open();
    expect(await screen.findByText('Look closer')).toBeTruthy();
    expect(ways()).toEqual(['/portfolio/history']);
  });

  it.each([['on Look around', { lookAround: true }], ['on a device with no account', { mode: 'solo', generatedFrom: 'demo' }]])('is not there %s', async (_where, over) => {
    await open(over);
    expect(ways()).toEqual([]);
  });
});
