/** What the tutor is told of a portfolio. Every holding here is made up. */
import { describe, expect, it } from 'vitest';
import { tutorBook, type TutorBookInput } from '@/lib/ai/tutor-book';
import { demoDashboardData } from '@/lib/demo-data';
import type { PortfolioHolding, SignalRow } from '@/types/scanner';

const NOW = new Date('2026-12-27T09:00:00Z');
const held = (symbol: string, quantity: number, price: number, more: Partial<PortfolioHolding> = {}): PortfolioHolding => ({
  ...demoDashboardData.portfolio[0]!,
  id: symbol, symbol, quantity, averagePrice: 10, currentPrice: price, marketValue: quantity * price, currency: 'USD',
  priceAsOf: '2026-12-24T21:00:00Z', priceBarDay: '2026-12-24', priceFinal: true, priceSource: undefined, splitCheck: undefined, splitUnclear: undefined, ...more,
});
const scan = (symbol: string, more: Partial<SignalRow>): SignalRow => ({ ...demoDashboardData.signals[0]!, symbol, sample: undefined, lifecycleState: 'unchanged', ...more });
const read = (input: Partial<TutorBookInput>) => tutorBook({ portfolio: [], watched: [], signals: [], baseCurrency: 'USD', ...input }, NOW);

describe("the reader's portfolio, for a lesson", () => {
  it('is each name once, the largest first, with the day of its prices', () => {
    const book = read({ portfolio: [held('BBBX', 5, 60), held('AAAX', 6, 100), held('AAAX', 4, 100)] });
    expect(book.parts.map(({ symbol, value, share }) => [symbol, value, Math.round(share)])).toEqual([['AAAX', 1000, 77], ['BBBX', 300, 23]]);
    expect([book.held, book.currency, book.past]).toEqual([2, 'USD', '77']);
    expect(book.notes).toEqual(['Prices at the last close, Thu 24 Dec, Yahoo Finance.']);
  });

  it('is in one currency, and says at what rate', () => {
    const book = read({ portfolio: [held('AAAX', 10, 100), held('BBB.AX', 50, 45, { currency: 'AUD' })], baseCurrency: 'AUD', fx: { asOf: '24 Dec', usdPer: { AUD: 0.65 } } });
    expect(book.parts.map(({ symbol, value }) => [symbol, Math.round(value)])).toEqual([['BBB.AX', 2250], ['AAAX', 1538]]);
    expect(book.notes[0]).toMatch(/^Includes US\$1,000\.00 converted at 1\.5385 AUD per USD \(24 Dec\)\.$/);
  });

  it('names who is left out, and calls nothing too big a share while one is', () => {
    const book = read({ portfolio: [held('AAAX', 10, 100), held('BBBX', 10, Number.NaN)] });
    expect([book.parts.length, book.held, book.past]).toEqual([1, 2, undefined]);
    expect(book.notes[0]).toContain('BBBX');
  });

  it('is past the size limit only where the reader set it, and never with one name', () => {
    const two = [held('AAAX', 10, 100), held('BBBX', 9, 100)];
    expect(read({ portfolio: two, maxPositionPct: 60 }).past).toBeUndefined();
    expect(read({ portfolio: two, maxPositionPct: 50 }).past).toBe('53');
    expect(read({ portfolio: two.slice(0, 1) }).past).toBeUndefined();
  });

  it('gives no picture on share counts it could not check, or with no price, and says which', () => {
    expect(read({ portfolio: [held('AAAX', 10, 100, { splitCheck: 'failed' })] })).toMatchObject({ parts: [], unread: 'Lyra could not check your holdings for share splits just now.' });
    expect(read({ portfolio: [held('AAAX', 10, Number.NaN)] })).toMatchObject({ parts: [], unread: 'Lyra has no price for what you hold just now.' });
    expect(read({}).unread).toBeUndefined();
  });

  it('counts a watched name\'s RSI and a held name\'s new signal from the scan, never from a sample row', () => {
    const portfolio = [held('AAAX', 10, 100)];
    const watched = [{ symbol: 'CCCX' }, { symbol: 'DDDX' }, { symbol: 'EEEX' }];
    const signals = [scan('CCCX', { rsi: 41 }), scan('DDDX', { rsi: 44, sample: true }), scan('AAAX', { lifecycleState: 'new_signal' })];
    expect(read({ portfolio, watched, signals })).toMatchObject({ rsi: 1, newSignal: true });
    expect(read({ portfolio, watched, signals: signals.map((row) => ({ ...row, sample: true })) })).toMatchObject({ rsi: 0, newSignal: false });
  });
});
