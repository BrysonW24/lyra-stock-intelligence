import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/market/cap-currency', () => ({
  checkedCap: () => ({ marketCap: null, note: null, sourceName: null }),
  listedInUsd: () => false,
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: vi.fn() }));

import { mapFundamentalsRow } from '@/lib/fundamentals-live';

const row = (price_to_sales: string | number | null) =>
  mapFundamentalsRow({ symbol: 'syn', snapshot_date: '2026-12-11', pe: '20', price_to_sales, gross_margin: '40', source_name: 'Example' });

describe('stored fundamentals numeric mapping', () => {
  it('rejects coerced phantom multiples but preserves other valid figures', () => {
    for (const bad of [' ', '0x10', '1e+']) {
      const mapped = row(bad);
      expect(mapped?.priceToSales).toBeNull();
      expect(mapped?.pe).toBe(20);
      expect(mapped?.grossMarginPct).toBe(40);
      expect(mapped?.symbol).toBe('SYN');
      expect(mapped?.snapshotDate).toBe('2026-12-11');
    }
  });

  it('keeps decimal, scientific notation and genuine zero as data', () => {
    expect(row('28.4')?.priceToSales).toBe(28.4);
    expect(row('2.5e1')?.priceToSales).toBe(25);
    expect(row('0')?.priceToSales).toBe(0);
    expect(row(null)?.priceToSales).toBeNull();
  });
});
