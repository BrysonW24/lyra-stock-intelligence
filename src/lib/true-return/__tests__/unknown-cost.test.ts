import { describe, expect, it } from 'vitest';
import { afterTax } from '@/lib/true-return/after-tax';
import { soldFromLots, type ReadLot } from '@/lib/true-return/sold-lots';
import { parcelsOf, trueReturn } from '@/lib/true-return/true-return';

const symbol = 'ZZA.AX';
const split = { [symbol]: { splits: [], closes: {} } };
const today = '2026-12-23';
const market = { indices: { AUD: { dates: ['2025-01-02', '2026-12-23'], closes: [100, 110] } } };
const piece = (part: number, cost: number | null, worth = 150): ReadLot => ({
  symbol, currency: 'AUD', quantity: 1, boughtOn: '2025-01-02', cost,
  soldOn: '2026-12-01', proceeds: worth, tradeNumber: 'broker:42',
  fingerprint: 'one fictional sale', piece: part,
});
const read = (lots: ReadLot[]) => soldFromLots(lots, split, today);

describe('saved sale cost is unknown, not zero', () => {
  it('counts only the priced piece of a mixed full exit in return and tax', () => {
    const sold = read([piece(1, 100), piece(2, null)]);
    expect(sold.parcels).toMatchObject([{ cost: 100, worth: 150, shares: 1 }]);
    expect(sold.leftOut).toMatchObject([{ reason: 'cost', worth: 150, shares: 1 }]);
    const book = parcelsOf([], sold);
    expect(book.parcels).toHaveLength(1);
    expect(book.leftOut).toMatchObject([{ reason: 'cost', soldOn: '2026-12-01' }]);
    const result = trueReturn(book, 'AUD', market, null)!;
    expect(result.sold.gain).toBe(50);
    expect(result.sold.cost).toBe(100);
    expect(result.leftOut).toMatchObject([{ reason: 'cost' }]);
    const tax = afterTax({ book, taxPct: 30, rates: null, today });
    expect(tax).toMatchObject({ sold: { paid: 100, received: 150, taxable: 25, tax: 7.5 }, leftOut: [{ reason: 'cost' }] });
  });

  it('shows no aggregate gain or tax when every cost is unknown', () => {
    const book = parcelsOf([], read([piece(1, null)]));
    expect(book.parcels).toEqual([]);
    expect(book.leftOut).toMatchObject([{ reason: 'cost' }]);
    expect(trueReturn(book, 'AUD', market, null)).toBeNull();
    expect(afterTax({ book, taxPct: 30, rates: null, today })).toMatchObject({ sold: null, leftOut: [{ reason: 'cost' }] });
  });

  it('preserves a priced sale whose actual gain and tax are zero', () => {
    const book = parcelsOf([], read([piece(1, 150)]));
    expect(book.leftOut).toEqual([]);
    expect(trueReturn(book, 'AUD', market, null)).toMatchObject({ sold: { cost: 150, gain: 0 }, yoursPct: 0 });
    expect(afterTax({ book, taxPct: 30, rates: null, today })).toMatchObject({ sold: { paid: 150, received: 150, taxable: 0, tax: 0 }, leftOut: [] });
  });
});
