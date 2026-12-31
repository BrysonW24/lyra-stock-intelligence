import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/market/cap-currency', () => ({ checkedCap: () => ({ marketCap: null, note: null, sourceName: null }), listedInUsd: () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: vi.fn() }));
import { mapFundamentalsRow } from '@/lib/fundamentals-live';

const read = (price_to_sales: string, pe: string | null = '21') => mapFundamentalsRow({ symbol: 'SYN', snapshot_date: '2026-12-14', pe, price_to_sales });

describe('stored multiple underflow', () => {
  it('does not turn a nonzero decimal that underflows into a real zero', () => {
    expect(read('1e-324')?.priceToSales).toBeNull();
    expect(read('-1e-400')?.priceToSales).toBeNull();
    expect(read('1e-324', null)).toBeNull();
  });
  it('retains true zero and representable positive decimals', () => {
    expect(read('0e-324')?.priceToSales).toBe(0);
    expect(read('0.00e+34')?.priceToSales).toBe(0);
    expect(read('5e-324')?.priceToSales).toBe(5e-324);
    expect(read('0.004')?.priceToSales).toBe(0.004);
    expect(read('1e-324')?.pe).toBe(21);
  });
});
