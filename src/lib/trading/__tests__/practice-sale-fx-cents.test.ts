import { expect, it, vi } from 'vitest';
import { currencyCostOn } from '../paper-money';
import { setAsideFor } from '../waiting-orders';
import { saveClose, type ServerClient } from '../paper-account-repo';

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => { throw new Error('Skip equity snapshot'); } }));
vi.mock('../trade-splits-read', () => ({ readTradeSplits: async () => () => [] }));

// Half of the $3 entry fee and one $3 commission leave $14.50 before conversion.
// For AUD, 29 USD × 0.005 = 0.145 USD, rounded to $0.15 before subtracting it.
it.each([
  { currency: 'AUD', currencyCost: 0.15, realisedPnl: 14.35 },
  { currency: 'USD', currencyCost: 0, realisedPnl: 14.50 },
])('saves and reports the exact net on a one-share USD partial sale in a $currency account',
  async ({ currency, currencyCost, realisedPnl }) => {
    const lot = {
      id: '11111111-1111-4111-8111-111111111111', symbol: 'SYN',
      entry_time: '2026-12-21T15:00:00Z', price_day: '2026-12-21',
      quantity: 2, entry_price: 10, fees: 3, risk_snapshot: { currency_cost: 0 },
    };
    const sale = {
      symbol: lot.symbol, priceDay: lot.price_day, exitPrice: 29, exitFee: 3,
      quantity: 1, expectedShares: 2, selectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    };
    const calls: { name: string; args: unknown }[] = [];
    const supabase = {
      from(table: string) {
        const data = table === 'paper_accounts' ? { id: 'practice', currency } : { quantity: lot.quantity };
        return {
          select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
          maybeSingle: () => ({ data, error: null }),
          is: () => ({ data: [lot], error: null }),
        };
      },
      rpc(name: string, args: unknown) {
        calls.push({ name, args });
        return { data: { saved: true, request: sale.selectionId, quantity: 1 }, error: null };
      },
    } as unknown as ServerClient;

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-21T21:00:00Z'));
      const result = await saveClose({ supabase, userId: 'synthetic' }, sale);
      expect(calls).toHaveLength(1);
      expect.soft(calls[0]).toMatchObject({
        name: 'save_practice_sale',
        args: {
          p_request: sale.selectionId, p_symbol: 'SYN', p_price: 29, p_fee: 3, p_expected: 2, p_quantity: 1,
          p_pieces: [{ id: lot.id, sold: 1, sold_original: 1, purchase_fee: 1.50, sale_fee: 3, pnl: realisedPnl }],
        },
      });
      expect(result).toMatchObject({ soldQuantity: 1, exitPrice: 29, currencyCost, realisedPnl });
    } finally {
      vi.useRealTimers();
    }
  });

it('uses the same half-cent boundary for a waiting order and the recorded sale', () => {
  expect([28.99, 29, 29.01].map(price => currencyCostOn(price, 'SYN', 'AUD'))).toEqual([0.14, 0.15, 0.15]);
  expect(currencyCostOn(0.29, 'SYN', 'AUD', 100)).toBe(0.15);
  expect(currencyCostOn(29, 'SYN', 'USD')).toBe(0);
  expect(currencyCostOn(29, 'SYN', null)).toBeNull();
  expect(setAsideFor(1, 29, { perUnit: 1, changes: true })).toBe(32.15);
});
