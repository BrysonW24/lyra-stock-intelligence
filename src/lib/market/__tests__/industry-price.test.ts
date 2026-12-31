import { describe, expect, it } from 'vitest';
import { industryPrice, type DatedPrice } from '@/lib/market/industry-price';
import type { CompanyValueRow } from '@/lib/sec/company-value';

const NOW = new Date('2026-12-31T06:00:00Z');

/** Made-up: one share and one dollar of profit, so a company's price is its P/E. */
const filed = (symbol: string, price: number, change: Partial<CompanyValueRow> = {}): CompanyValueRow => ({
  symbol, read_at: '2026-12-28T20:00:00Z', price_at_read: price, profit_usd: 1, profit_from: '2025-10-01', profit_to: '2026-09-30',
  no_profit_reason: null, diluted_shares: 1, cover_shares: null, cover_on: null, no_value_reason: null, ...change,
});

function compare(companies: Array<[string[], number | null, Partial<CompanyValueRow>?]>, days: Record<string, string | null> = {}) {
  const prices = new Map<string, DatedPrice>();
  const values: Record<string, CompanyValueRow> = {};
  for (const [listings, price, change] of companies) {
    for (const name of listings) {
      if (price !== null) prices.set(name, { close: price, day: name in days ? days[name]! : '2026-12-30' });
      values[name] = filed(name, price ?? 10, change);
    }
  }
  return industryPrice({ industry: 'Semiconductors & Related Devices', peers: companies.map(([listings]) => listings) }, prices, values, NOW);
}

describe("a company's price beside its industry", () => {
  it('gives the middle and the middle half of the others', () => {
    const answer = compare([[['A'], 10], [['B'], 20], [['C'], 30], [['D'], 40], [['E'], 50]]);
    expect(answer.spread).toEqual({ middle: 30, low: 20, high: 40 });
    expect(answer.others).toBe(5);
    expect(answer.leftOut).toEqual({ loss: 0, old: 0, missing: 0 });
  });

  it('leaves out a loss, an old report and a missing figure, each under its own count, and never as nought', () => {
    const answer = compare([
      [['A'], 10], [['B'], 20], [['C'], 30], [['D'], 40], [['E'], 50],
      [['LOSS'], 60, { profit_usd: -5 }],
      [['OLD'], 70, { profit_to: '2026-01-31' }],
      [['GAP'], 80, { profit_usd: null, no_profit_reason: 'quarter_missing' }],
      [['NOPRICE'], null],
    ]);
    expect(answer.spread?.middle).toBe(30);
    expect(answer.others).toBe(5);
    expect(answer.leftOut).toEqual({ loss: 1, old: 1, missing: 2 });
  });

  it('counts two share classes as one company', () => {
    const answer = compare([[['A', 'A2'], 10], [['B'], 20], [['C'], 30], [['D'], 40], [['E'], 50]]);
    expect(answer.others).toBe(5);
    expect(answer.spread?.middle).toBe(30);
  });

  it('gives the oldest and newest day of the prices behind the middle, and none when one is not known', () => {
    const five: Parameters<typeof compare>[0] = [[['A'], 10], [['B'], 20], [['C'], 30], [['D'], 40], [['E'], 50]];
    expect(compare(five, { C: '2026-12-29' }).pricesOn).toEqual({ from: '2026-12-29', to: '2026-12-30' });
    expect(compare(five, { C: null }).pricesOn).toBeNull();
    // One left out of the middle does not date it.
    expect(compare([...five, [['LOSS'], 60, { profit_usd: -5 }]], { LOSS: '2026-12-01' }).pricesOn).toEqual({ from: '2026-12-30', to: '2026-12-30' });
  });

  it('names no middle with under five, and still says how many there are', () => {
    const answer = compare([[['A'], 10], [['B'], 20], [['C'], 30], [['D'], 40], [['LOSS'], 60, { profit_usd: 0 }]]);
    expect(answer.spread).toBeNull();
    expect(answer.others).toBe(4);
    expect(answer.leftOut.loss).toBe(1);
  });
});
