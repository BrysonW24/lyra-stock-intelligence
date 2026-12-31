import { expect, it, vi } from 'vitest';
import { saveClose, type ServerClient } from '../paper-account-repo';

vi.mock('../trade-splits-read', () => ({
  readTradeSplits: async () => () => [{ date: '2026-12-22', factor: 0.25, label: '1 for 4' }],
}));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => { throw new Error('No equity read in this test'); } }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));

it('reconciles one commission and one sale result over four reverse-split practice lots', async () => {
  const lots = [19, 19, 19, 195].map((quantity, i) => ({
    id: '11111111-1111-4111-8111-' + String(i + 1).padStart(12, '0'),
    symbol: 'SYN', entry_time: '2026-12-21T15:0' + i + ':00Z', price_day: '2026-12-21',
    quantity, entry_price: 10, fees: 3, risk_snapshot: { currency_cost: 0 },
  }));
  type Part = { id: string; sold: number; sold_original: number; purchase_fee: number; sale_fee: number; pnl: number };
  const calls: { name: string; parts: Part[]; fee: number }[] = [];
  const supabase = {
    from(table: string) {
      return {
        select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
        is: () => ({ data: [...lots].reverse(), error: null }),
        maybeSingle: () => ({ data: table === 'paper_accounts' ? { id: 'test', currency: 'USD' } : { quantity: 252 }, error: null }),
      };
    },
    rpc(name: string, args: { p_pieces: Part[]; p_fee: number; p_request: string; p_quantity: number }) {
      calls.push({ name, parts: args.p_pieces, fee: args.p_fee });
      return { data: { saved: true, request: args.p_request, quantity: args.p_quantity }, error: null };
    },
  } as unknown as ServerClient;
  const sale = { symbol: 'SYN', priceDay: '2026-12-23', quantity: 50, expectedShares: 63,
    selectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', exitPrice: 40.01, exitFee: 3 };
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-12-28T21:00:00Z'));
    const result = await saveClose({ supabase, userId: 'synthetic' }, sale);
    expect(calls).toHaveLength(1);
    const [{ name, parts, fee }] = calls;
    expect([name, fee]).toEqual(['save_practice_sale', 3]);
    expect(parts.map(p => p.id)).toEqual(lots.map(r => r.id));
    expect(parts.map(p => p.sold)).toEqual([4.75, 4.75, 4.75, 35.75]);
    expect(parts.map(p => p.sold_original)).toEqual([19, 19, 19, 143]);
    expect(parts.map(p => p.purchase_fee)).toEqual([3, 3, 3, 2.20]);
    const cents = (n: number) => Math.round(n * 100);
    expect(parts.reduce((sum, p) => sum + cents(p.sale_fee), 0)).toBe(300);
    expect(1200 - parts.reduce((sum, p) => sum + cents(p.purchase_fee), 0)).toBe(80);
    // Cumulative half-cent at 4.75/50 of $3. Total net = $2000.50 - $2000 - $11.20 - $3.
    expect.soft(parts.map(p => cents(p.sale_fee))).toEqual([29, 28, 29, 214]);
    expect.soft(parts.map(p => cents(p.pnl))).toEqual([-324, -324, -324, -398]);
    expect.soft(parts.reduce((sum, p) => sum + cents(p.pnl), 0)).toBe(-1370);
    expect(result).toMatchObject({ realisedPnl: -13.70 });
  } finally {
    vi.useRealTimers();
  }
});
