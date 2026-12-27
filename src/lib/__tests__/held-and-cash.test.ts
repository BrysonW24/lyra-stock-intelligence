/** The two sums behind Your money's pictures: the cash beside what is held, and the largest holding beside the limit. */
import { describe, expect, it } from 'vitest';
import { heldAndCash, heldBook, largestBeside } from '@/lib/held-and-cash';
import type { PortfolioHolding } from '@/types/scanner';

const holding = (symbol: string, marketValue: number, portfolioWeight: number, over: Partial<PortfolioHolding> = {}) =>
  ({ symbol, quantity: 10, averagePrice: 100, currentPrice: marketValue / 10, marketValue, portfolioWeight, currency: 'AUD', ...over }) as PortfolioHolding;
const RATE = { asOf: '24 Dec', usdPer: { AUD: 0.65 }, source: 'European Central Bank' };
const BOOK = [holding('BHP.AX', 14_688, 17), holding('CBA.AX', 32_832, 38), holding('CSL.AX', 16_416, 19), holding('WES.AX', 22_464, 26)];

describe('heldBook', () => {
  it('has every name once, the largest first, and the largest one\'s share', () => {
    const book = heldBook([...BOOK, holding('BHP.AX', 1_000, 1)], null)!;
    expect(book.parts.map(({ symbol, value }) => [symbol, value])).toEqual([['CBA.AX', 32_832], ['WES.AX', 22_464], ['CSL.AX', 16_416], ['BHP.AX', 15_688]]);
    expect(book.largest).toEqual({ symbol: 'CBA.AX', share: 38 });
  });

  it('is nothing with no holdings, or when one has no price or a share count in doubt: a part is never drawn as the whole', () => {
    expect(heldBook([], null)).toBeNull();
    for (const over of [{ marketValue: Number.NaN }, { splitCheck: 'pending' }, { splitCheck: 'failed' }, { splitUnclear: true }, { retired: true }] as Array<Partial<PortfolioHolding>>) {
      expect(heldBook([...BOOK.slice(1), holding('BHP.AX', 14_688, 17, over)], null), JSON.stringify(over)).toBeNull();
    }
  });

  it('names no largest for one holding, which is all of it by arithmetic', () => {
    expect(heldBook([holding('CBA.AX', 5_000, 100)], null)).toMatchObject({ parts: [{ symbol: 'CBA.AX' }], largest: null });
  });

  it('sizes two currencies at the day\'s rate, and names no largest without one', () => {
    const two = [holding('CBA.AX', 6_500, Number.NaN), holding('NVDA', 6_500, Number.NaN, { currency: 'USD' })];
    expect(heldBook(two, null)?.largest).toBeNull();
    const largest = heldBook(two, RATE)!.largest!;
    // US$6,500 is A$10,000, so it is 10,000 of 16,500.
    expect(largest.symbol).toBe('NVDA');
    expect(largest.share).toBeCloseTo((10_000 / 16_500) * 100, 6);
  });
});

describe('heldAndCash', () => {
  it('adds up what is held in the currency of the cash, with no rate where none was used', () => {
    const sum = heldAndCash(heldBook(BOOK, RATE), 'AUD', 5_000)!;
    expect(sum.held).toBe(86_400);
    expect(sum.rate).toBeNull();
  });

  it('is nothing before cash is typed, and nothing without a rate for a holding', () => {
    const book = heldBook(BOOK, null);
    for (const cash of [undefined, 0]) expect(heldAndCash(book, 'AUD', cash)).toBeNull();
    expect(heldAndCash(book, 'USD', 5_000)).toBeNull();
    expect(heldAndCash(heldBook(BOOK, RATE), 'GBP', 5_000)).toBeNull();
    expect(heldAndCash(null, 'AUD', 5_000)).toBeNull();
  });

  it('puts another currency in at the day\'s rate and says which rate', () => {
    const sum = heldAndCash(heldBook(BOOK, RATE), 'USD', 5_000)!;
    expect(sum.held).toBeCloseTo(86_400 * 0.65, 6);
    expect(sum.rate).toBe(RATE);
  });

  it('needs no rate for holdings and cash in one currency, whichever it is', () => {
    const pounds = heldBook([holding('AAA.L', 2_000, 100, { currency: 'GBP' })], RATE);
    expect(heldAndCash(pounds, 'GBP', 500)).toEqual({ held: 2_000, parts: [{ symbol: 'AAA.L', value: 2_000 }], rate: null });
  });
});

describe('largestBeside', () => {
  it('is past a limit only by more than two decimals show, and is said with as many as show it', () => {
    expect(largestBeside(38.2, 15)).toEqual({ said: '38', past: true });
    expect(largestBeside(15.3, 15)).toEqual({ said: '15.3', past: true });
    expect(largestBeside(15.001, 15)).toEqual({ said: '15', past: false });
    expect(largestBeside(14.6, 20)).toEqual({ said: '15', past: false });
    expect(largestBeside(38.2, undefined)).toEqual({ said: '38', past: false });
  });
});
