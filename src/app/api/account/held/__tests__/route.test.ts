import { beforeEach, describe, expect, it, vi } from 'vitest';

const RATE = { asOf: '24 Dec', usdPer: { AUD: 0.65 }, source: 'European Central Bank' };
const site = vi.hoisted(() => ({ configured: true, user: 'owner' as string | null, data: {} as Record<string, unknown>, reads: 0 }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => (site.configured ? { auth: { getUser: async () => ({ data: { user: site.user ? { id: site.user } : null } }) } } : null),
}));
vi.mock('@/lib/data', () => ({
  bookFxRates: async () => RATE,
  getDashboardData: async () => {
    site.reads += 1;
    if (site.data.throws) throw new Error('down');
    return site.data;
  },
}));

import { GET } from '../route';

const holding = (symbol: string, marketValue: number, portfolioWeight: number) => ({ symbol, quantity: 10, averagePrice: 100, currentPrice: marketValue / 10, marketValue, portfolioWeight, currency: 'AUD', priceBarDay: '2026-12-04', priceFinal: true });

beforeEach(() => {
  Object.assign(site, { configured: true, user: 'owner', data: { portfolio: [holding('BHP.AX', 4_000, 40), holding('CBA.AX', 6_000, 60)], fx: RATE }, reads: 0 });
});

describe('GET /api/account/held', () => {
  it('sends the reader each name\'s worth and the largest one\'s share, with the close they are at, and nothing else of the holding', async () => {
    const response = await GET();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      ok: true,
      book: { parts: [{ symbol: 'CBA.AX', value: 6_000, currency: 'AUD' }, { symbol: 'BHP.AX', value: 4_000, currency: 'AUD' }], largest: { symbol: 'CBA.AX', share: 60 }, fx: RATE, prices: "Prices: Yahoo Finance, Fri 4 Dec's close" },
      fx: RATE,
    });
  });

  it.each([['nobody is signed in', { user: null }], ['there are no accounts', { configured: false }]])('sends the rate alone when %s, and reads no holdings', async (_when, given) => {
    Object.assign(site, given);
    expect(await (await GET()).json()).toEqual({ ok: true, book: null, fx: RATE });
    expect(site.reads).toBe(0);
  });

  it.each([['could not be read', { unavailable: true, portfolio: [] }], ['threw', { throws: true }]])('fails, and never says there are none, when the holdings %s', async (_when, data) => {
    site.data = data;
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
  });
});
