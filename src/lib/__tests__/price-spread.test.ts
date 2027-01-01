/** How widely the others' prices spread, and every company left out given a reason. Made-up figures throughout. */
import { describe, expect, it } from 'vitest';
import type { PriceRow } from '@/lib/price-context';
import { halfWords, leftOutCount, priceSpread, spreadColumns, spreadNotes, spreadTitle } from '@/lib/price-spread';

const row = (symbol: string, pe: number | null, priceToSales: number | null = 2): PriceRow => ({ symbol, pe, priceToSales });
const peers = (count: number, from = 1) => Array.from({ length: count }, (_, index) => row(`P${index}`, from + index));
const names = (rows: readonly PriceRow[], ...more: string[]) => [...rows.map(({ symbol }) => symbol), ...more];

describe('who is counted', () => {
  it('gives every other company a place, and adds up', () => {
    const rows = [row('OWN', 20), ...peers(25), row('LOSS', -3), row('NIL', 0), row('GAP', null)];
    const spread = priceSpread('OWN', rows, { OLD: 'old', TWO: 'differ' }, names(rows, 'OLD', 'TWO', 'NEVER'))!;
    expect(spread.others).toHaveLength(25);
    expect(spread.leftOut).toEqual({ loss: 2, none: 2, old: 1, differ: 1 });
    expect(spread.others.length + leftOutCount(spread)).toBe(names(rows, 'OLD', 'TWO', 'NEVER').length - 1);
    expect(spread.context?.others).toBe(25);
  });

  it('leaves nobody out for a loss when the price is set against sales', () => {
    const rows = [row('OWN', -4, 3), ...peers(21), row('LOSS', -3, 5), row('GAP', 12, null)];
    const spread = priceSpread('OWN', rows, {}, names(rows))!;
    expect(spread.measure).toBe('sales');
    expect(spread.others).toHaveLength(22);
    expect(spread.leftOut).toEqual({ loss: 0, none: 1, old: 0, differ: 0 });
    expect(spreadTitle(spread)).toBe('3.0 years of sales, dearer than most');
    expect(spreadNotes(spread)[0]).toContain('made no profit');
  });

  it('names no middle under twenty, and nothing for a company with no figure', () => {
    const rows = [row('OWN', 20), ...peers(14), row('LOSS', -3)];
    const few = priceSpread('OWN', rows, {}, names(rows))!;
    expect(few).toMatchObject({ context: null, half: null, leftOut: { loss: 1 } });
    expect(spreadTitle(few)).toBe('Not enough to compare');
    expect(priceSpread('NEVER', rows, {}, names(rows, 'NEVER'))).toBeNull();
    expect(priceSpread('GAP', [...rows, row('GAP', null)], {}, names(rows, 'GAP'))).toBeNull();
  });
});

describe('the picture', () => {
  it('stands every company in one column, and keeps the far ones at the end', () => {
    const rows = [row('OWN', 500), ...peers(70), row('FAR', 900)];
    const spread = priceSpread('OWN', rows, {}, names(rows))!;
    const drawn = spreadColumns(spread, spread.half!);
    expect(drawn.counts).toHaveLength(17);
    expect(drawn.counts.reduce((sum, count) => sum + count, 0)).toBe(spread.others.length);
    expect(drawn.counts.at(-1)).toBe(1);
    expect(drawn.ticks.map(({ label }) => label)).toEqual(['0', '20', '40', '60', '80+']);
    expect(drawn.own).toBeLessThan(100);
    expect(drawn.half.from).toBeLessThan(drawn.half.to);
  });

  it('reads the middle half between the two nearest companies', () => {
    const rows = [row('OWN', 20), ...peers(21, 10)];
    const spread = priceSpread('OWN', rows, {}, names(rows))!;
    expect(spread.half).toEqual({ from: 15, to: 25 });
    expect(halfWords(spread.half!)).toBe('15 to 25');
    expect(spreadTitle(spread)).toBe('20.0 years of profit, near the middle');
  });

  it('calls a low price neither good nor a bargain', () => {
    const rows = [row('OWN', 1), ...peers(25, 10)];
    expect(spreadNotes(priceSpread('OWN', rows, {}, names(rows))!)).toEqual(['A low figure can mean trouble is expected.', 'It does not mean a bargain.']);
  });
});
