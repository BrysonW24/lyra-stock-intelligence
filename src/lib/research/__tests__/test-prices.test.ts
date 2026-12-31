import { describe, expect, it } from 'vitest';
import { pricesFrom, type ShareEventRow, type StoredPrices } from '../test-prices';

const split = (symbol: string, day: string, value: number): ShareEventRow => ({ symbol, day, kind: 'split', value });
const stored = (over: Partial<StoredPrices>): StoredPrices => ({
  closes: [],
  events: [],
  readTo: [
    { exchange: 'US', day: '2026-12-31' },
    { exchange: 'ASX', day: '2026-12-31' },
  ],
  finalValue: () => null,
  ...over,
});

describe('the prices the forward test reads', () => {
  it('works a split in, from the day it took effect', () => {
    const { closeOn } = pricesFrom(
      stored({
        closes: [
          { symbol: 'AAA', day: '2026-06-01', close: 100 },
          { symbol: 'AAA', day: '2026-06-10', close: 11 },
          { symbol: 'AAA', day: '2026-06-20', close: 6 },
        ],
        // Ten for one, then two for one. The dividend changes nothing.
        events: [split('AAA', '2026-06-10', 10), split('AAA', '2026-06-15', 2), { symbol: 'AAA', day: '2026-06-12', kind: 'dividend', value: 3 }],
      }),
    );
    expect(closeOn('AAA', '2026-06-01')).toBeCloseTo(5);
    expect(closeOn('AAA', '2026-06-10')).toBeCloseTo(5.5);
    expect(closeOn('AAA', '2026-06-20')).toBe(6);
  });

  it('has no close for a day nobody traded, or one it was never given', () => {
    const { closeOn } = pricesFrom(stored({ closes: [{ symbol: 'AAA', day: '2026-06-01', close: null }] }));
    expect(closeOn('AAA', '2026-06-01')).toBeNull();
    expect(closeOn('AAA', '2026-06-02')).toBeNull();
  });

  it('counts a split under a company’s new ticker, and none before the letters were its own', () => {
    // Pure Storage has traded as P since 17 April 2026.
    const { closeOn } = pricesFrom(
      stored({ closes: [{ symbol: 'PSTG', day: '2026-04-06', close: 100 }], events: [split('P', '2026-04-10', 5), split('P', '2026-05-01', 4)] }),
    );
    expect(closeOn('PSTG', '2026-04-06')).toBe(25);
  });

  it('never applies the next owner’s split to a company that was bought', () => {
    // Qorvo was bought on 5 October 2026.
    const { closeOn } = pricesFrom(stored({ closes: [{ symbol: 'QRVO', day: '2026-09-16', close: 100 }], events: [split('QRVO', '2026-11-02', 2)] }));
    expect(closeOn('QRVO', '2026-09-16')).toBe(100);
  });

  it('is only as complete as the exchange furthest behind, and not at all while one is unread', () => {
    const us = { exchange: 'US', day: '2026-12-30' } as const;
    expect(pricesFrom(stored({ readTo: [us, { exchange: 'ASX', day: '2026-12-29' }] })).readTo).toBe('2026-12-29');
    expect(pricesFrom(stored({ readTo: [us] })).readTo).toBe('');
  });
});
