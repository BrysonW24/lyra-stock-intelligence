import { describe, expect, it } from 'vitest';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { accountLine, covers, endOnWorth, fillsOf, inSpan, lineMarks, sessionOf, spansOf, type AccountLine, type LineTrade } from '../account-line';

// Made-up prices. 7 Dec 2026 is a Monday.
const trade = (over: Partial<LineTrade> = {}): LineTrade => ({ symbol: 'NVDA', currency: 'USD', quantity: 10, price: 100, fees: 1, boughtAt: '2026-12-07T16:00:00Z', became: 1, sold: null, ...over });
const series = (closes: Record<string, number>): IndexSeries => ({ dates: Object.keys(closes), closes: Object.values(closes) });
const week = series({ '2026-12-04': 90, '2026-12-07': 101, '2026-12-08': 103, '2026-12-09': 99, '2026-12-10': 110 });
const one = () => 1;

describe('the session a trade counts from', () => {
  it('is the exchange\'s own day, and Friday for one made at the weekend', () => {
    expect(sessionOf('2026-12-08T01:00:00Z', 'NVDA')).toBe('2026-12-07');
    expect(sessionOf('2026-12-08T01:00:00Z', 'BHP.AX')).toBe('2026-12-08');
    expect(sessionOf('2026-12-12T16:00:00Z', 'NVDA')).toBe('2026-12-11');
  });
});

describe('accountLine', () => {
  it('starts on the day of the first buy, less the price paid and the fee', () => {
    expect(accountLine([trade()], { NVDA: week }, one)).toEqual({ dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'], change: [9, 29, -11, 99] });
  });

  it('adds a later buy from its own day, and keeps what a sale made from the day it was sold', () => {
    const later = trade({ symbol: 'AMD', price: 50, quantity: 2, fees: 0, boughtAt: '2026-12-09T16:00:00Z' });
    const amd = series({ '2026-12-07': 40, '2026-12-08': 41, '2026-12-09': 52, '2026-12-10': 55 });
    const sold = trade({ sold: { at: '2026-12-09T17:00:00Z', price: 98, made: -22, quantity: 10 } });
    expect(accountLine([sold, later], { NVDA: week, AMD: amd }, one)?.change).toEqual([9, 29, -18, -12]);
  });

  it('counts each share at today\'s rate, and carries its last close over a day its exchange was shut', () => {
    const bhp = trade({ symbol: 'BHP.AX', currency: 'AUD', price: 40, fees: 0, boughtAt: '2026-12-07T01:00:00Z' });
    const closes = { NVDA: week, 'BHP.AX': series({ '2026-12-07': 42, '2026-12-08': 44, '2026-12-10': 45 }) };
    expect(accountLine([trade({ fees: 0 }), bhp], closes, (symbol) => (symbol === 'BHP.AX' ? 0.5 : 1))?.change).toEqual([20, 50, 10, 125]);
  });

  it('counts a buy in today\'s shares after a split', () => {
    const after = series({ '2026-12-07': 10.1, '2026-12-08': 10.3 });
    expect(accountLine([trade({ became: 10 })], { NVDA: after }, one)?.change).toEqual([9, 29]);
  });

  it('has nothing to draw with one day of closes, or no trades', () => {
    expect(accountLine([trade()], { NVDA: series({ '2026-12-04': 90, '2026-12-07': 101 }) }, one)).toBeNull();
    expect(accountLine([], {}, one)).toBeNull();
  });
});

describe('covers', () => {
  const held = { symbol: 'NVDA', boughtAt: '2026-12-07T16:00:00Z', soldAt: null };
  it('needs closes from the buy to today, or to the sale', () => {
    expect(covers(week, held, '2026-12-11')).toBe(true);
    expect(covers(week, held, '2027-01-20')).toBe(false);
    expect(covers(week, { ...held, soldAt: '2026-12-10T17:00:00Z' }, '2027-01-20')).toBe(true);
    expect(covers(series({ '2026-12-08': 1, '2026-12-09': 2 }), held, '2026-12-09')).toBe(false);
    expect(covers(series({}), held, '2026-12-09')).toBe(false);
  });
});

describe('endOnWorth', () => {
  const line: AccountLine = { dates: ['2026-12-07', '2026-12-08', '2026-12-09'], change: [9, 29, -11] };
  it('ends on the figure the page prints, on the day its prices are from', () => {
    expect(endOnWorth(line, 30.456, '2026-12-08')).toEqual({ dates: ['2026-12-07', '2026-12-08'], change: [9, 30.46] });
    expect(endOnWorth(line, 40, '2026-12-10')).toEqual({ dates: [...line.dates, '2026-12-10'], change: [9, 29, -11, 40] });
    expect(endOnWorth(line, -12, null)).toEqual({ dates: line.dates, change: [9, 29, -12] });
  });
  it('is empty when every trade is newer than the page\'s prices', () => {
    expect(endOnWorth(line, 1, '2026-12-04')).toEqual({ dates: [], change: [] });
  });
});

describe('the period', () => {
  const days = (count: number, from = '2026-11-02'): AccountLine => {
    const dates = Array.from({ length: count }, (_, place) => new Date(Date.parse(`${from}T00:00:00Z`) + place * 86_400_000).toISOString().slice(0, 10));
    return { dates, change: dates.map((_, place) => place) };
  };
  it('offers only what the account is old enough for', () => {
    expect(spansOf(days(5))).toEqual(['All']);
    expect(spansOf(days(20))).toEqual(['1W', 'All']);
    expect(spansOf(days(50))).toEqual(['1W', '1M', 'All']);
  });
  it('starts on the last day on or before the period', () => {
    const cut = inSpan(days(50), '1W');
    expect(cut.dates).toHaveLength(8);
    expect(cut.change[0]).toBe(42);
    expect(inSpan({ dates: ['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-14'], change: [1, 2, 3, 4] }, '1W')).toEqual({ dates: ['2026-12-04', '2026-12-08', '2026-12-14'], change: [2, 3, 4] });
  });
});

describe('the marks', () => {
  const line: AccountLine = { dates: week.dates.slice(1), change: [9, 29, -11, 99] };
  it('says what was bought and sold, the day and the price of one', () => {
    const fills = fillsOf([trade({ sold: { at: '2026-12-10T17:00:00Z', price: 109, made: 88, quantity: 10 } })]);
    expect(lineMarks(fills, line)).toEqual({ crowded: 0, pins: [
      { kind: 'buy', at: 0, title: 'Bought · 7 Dec 2026', detail: '10 NVDA at US$100.00' },
      { kind: 'sell', at: 3, title: 'Sold · 10 Dec 2026', detail: '10 NVDA at US$109.00' },
    ] });
  });
  it('makes one mark of the buys of a day, and names no price when there were two', () => {
    const twice = lineMarks(fillsOf([trade(), trade({ price: 102, quantity: 5 })]), line).pins;
    expect(twice.map(({ detail }) => detail)).toEqual(['15 NVDA']);
    const both = lineMarks(fillsOf([trade(), trade({ symbol: 'AMD' })]), line).pins;
    expect(both.map(({ detail }) => detail)).toEqual(['AMD and NVDA']);
  });
  it('gives no count of shares a split leaves unclear, and no price it does not have', () => {
    const [, sale] = lineMarks(fillsOf([trade({ sold: { at: '2026-12-10T17:00:00Z', price: null, made: 88, quantity: null } })]), line).pins;
    expect(sale?.detail).toBe('NVDA');
  });
  it('leaves out the older of two that are too close to press, and counts it', () => {
    const long: AccountLine = { dates: Array.from({ length: 30 }, (_, day) => `2026-11-${String(day + 1).padStart(2, '0')}`), change: Array.from({ length: 30 }, () => 1) };
    const at = (day: string) => trade({ boughtAt: `2026-11-${day}T17:00:00Z` });
    const { pins, crowded } = lineMarks(fillsOf([at('02'), at('17'), at('19')]), long);
    expect(pins.map(({ at: place }) => long.dates[place])).toEqual(['2026-11-02', '2026-11-19']);
    expect(crowded).toBe(1);
  });
  it('puts a trade made since the last price on the last day, and leaves out one before the period', () => {
    const { pins } = lineMarks(fillsOf([trade({ boughtAt: '2026-12-01T17:00:00Z' }), trade({ boughtAt: '2026-12-11T17:00:00Z' })]), line);
    expect(pins.map(({ at }) => at)).toEqual([3]);
  });
});
