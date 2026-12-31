/** What the Trade log's pictures read: a share's line since the trade, the reader's own line, and the marks on it. */
import { describe, expect, it } from 'vitest';
import { sinceTrade, tradeDayOf, tradeLine, tradeMarks } from '@/components/trades/trade-lines';
import type { HoldingTrade } from '@/components/trades/useTradeLogs';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import type { FrameMarket } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

// Eleven weekdays, so one place is a tenth of the line. 5 and 6 December are a weekend.
const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'];
const TODAY = '2026-12-16';
const rising = { dates, closes: dates.map((_, place) => 100 + place) };
const trade = (patch: Partial<HoldingTrade>): HoldingTrade => ({
  id: 'log-1', symbol: 'TSTA', side: 'buy', quantity_delta: 20, fill_price: 131.8, status: 'applied', created_at: '2026-12-15T22:00:00Z', traded_on: '2026-12-01', currency: 'USD', ...patch,
});
const held = (patch: Partial<PortfolioHolding>): PortfolioHolding =>
  ({ symbol: 'TSTA', quantity: 20, averagePrice: 100, currentPrice: 110, marketValue: 2200, currency: 'USD', purchaseDate: '2026-12-01', ...patch }) as PortfolioHolding;

describe('what a share has done since the trade', () => {
  it('runs from the close on the day of the trade to the latest close', () => {
    const since = sinceTrade('2026-12-08', rising, TODAY)!;
    expect(since.changePct).toBeCloseTo((110 / 105 - 1) * 100, 6);
    expect(since.points[0]).toBe(0);
    expect(since.points.at(-1)).toBe(since.changePct);
    expect(since.points).toHaveLength(6);
    expect(since.to).toBe(rising.dates.at(-1));
  });

  it('ends on the last finished day while a market is still trading', () => {
    const trading = { ...rising, lastDayFinished: false };
    const since = sinceTrade('2026-12-08', trading, TODAY)!;
    expect(since.changePct).toBeCloseTo((109 / 105 - 1) * 100, 6);
    expect(since.points).toHaveLength(5);
    expect(since.to).toBe(rising.dates.at(-2));
    expect(sinceTrade('2026-12-14', trading, TODAY), 'only the day still trading has come since').toBeNull();
    expect(sinceTrade('2026-12-08', { ...rising, lastDayFinished: true }, TODAY)!.changePct).toBeCloseTo((110 / 105 - 1) * 100, 6);
  });

  it('starts from the last close before a day nothing traded', () => {
    expect(sinceTrade('2026-12-06', rising, TODAY)!.changePct).toBeCloseTo((110 / 103 - 1) * 100, 6);
  });

  it('is nothing, never nought, where a close is missing', () => {
    expect(sinceTrade(null, rising, TODAY), 'no day given').toBeNull();
    expect(sinceTrade('2026-12-08', null, TODAY), 'no closes read').toBeNull();
    expect(sinceTrade('2026-11-02', rising, TODAY), 'the closes start after the trade').toBeNull();
    expect(sinceTrade('2026-12-15', rising, TODAY), 'no close after the day yet').toBeNull();
    expect(sinceTrade('2026-12-08', rising, '2027-03-01'), 'the closes stopped').toBeNull();
    expect(sinceTrade('2027-02-01', rising, '2027-02-02'), 'the closes stopped before the trade').toBeNull();
  });

  it('keeps a five-year line to what a row can show, and its last point is still the figure', () => {
    const days = Array.from({ length: 1200 }, (_, place) => new Date(Date.UTC(2022, 0, 1) + place * 86_400_000).toISOString().slice(0, 10));
    const since = sinceTrade(days[0]!, { dates: days, closes: days.map((_, place) => 100 + place) }, days.at(-1)!)!;
    expect(since.points).toHaveLength(60);
    expect(since.points[0]).toBe(0);
    expect(since.points.at(-1)).toBe(since.changePct);
  });
});

describe('the day a trade is placed on', () => {
  it('is the one its row shows, and none where none was given', () => {
    expect(tradeDayOf(trade({}))).toBe('2026-12-01');
    expect(tradeDayOf(trade({ traded_on: null }))).toBeNull();
  });
});

describe('the portfolio as one line', () => {
  const closes: ClosesBySymbol = { TSTA: rising, 'TSTB.AX': { dates, closes: dates.map(() => 50) } };
  const aussie = held({ symbol: 'TSTB.AX', currency: 'AUD', averagePrice: 50, currentPrice: 50, marketValue: 1000 });

  it('draws a book in one currency as it is', () => {
    const read = tradeLine([held({})], closes, null, 'Held');
    expect('line' in read && read.line.changePct).toBeCloseTo(10, 6);
    expect('line' in read && read.line.facts).toEqual([]);
  });

  it('draws three months, ending on the last close read', () => {
    const read = tradeLine([held({})], closes, null, '3M');
    expect('line' in read && read.line.dates.at(-1)).toBe('2026-12-15');
  });

  it('says why there is no line, and never draws a flat one', () => {
    expect(tradeLine([], null, null, 'Held')).toEqual({ why: ['No line yet.', 'It follows what you hold.'], open: [] });
    expect(tradeLine([held({})], null, null, 'Held')).toEqual({ why: ['No line is drawn: the daily prices of your holdings could not be read.'], open: [] });
    expect(tradeLine([held({}), aussie], closes, null, 'Held')).toEqual({ why: ['No line is drawn: the daily exchange rates could not be read just now.'], open: [] });
  });

  it("restates US and Australian shares together at each day's rate, and names whose rates they are", () => {
    // The US dollar buys 1.5 Australian dollars on the first day and 1.65 on the last, so the US share gains by both.
    const market = {
      audPerUsd: 1.65, rateSession: '2026-12-15', indices: { USD: null, AUD: null },
      rates: { dates, audPerUsd: dates.map((_, place) => 1.5 + place * 0.015), source: 'European Central Bank' },
    } as unknown as FrameMarket;
    const read = tradeLine([held({}), aussie], closes, market, 'Held');
    if (!('line' in read)) throw new Error('no line');
    // US$2,000 at 1.5 is A$3,000 and ends as US$2,200 at 1.65, A$3,630. A$1,000 stays A$1,000.
    expect(read.line.changePct).toBeCloseTo((4630 / 4000 - 1) * 100, 4);
    expect(read.line.facts.join(' ')).toContain("The line is in Australian dollars, each day at that day's exchange rate.");
    expect(read.line.facts.join(' ')).toContain('Exchange rates: European Central Bank.');
  });

  it('names a holding with no purchase date, for the reader to add one', () => {
    const read = tradeLine([held({}), held({ symbol: 'TSTC', purchaseDate: undefined })], { ...closes, TSTC: rising }, null, 'Held');
    expect(read.open).toEqual(['TSTC']);
  });
});

describe('the marks on the line', () => {
  const line = { dates, own: dates.map((_, place): number | null => place) };

  it('puts each trade on its day, in the words its row uses', () => {
    const { pins, placed, notes } = tradeMarks([trade({}), trade({ id: 'log-2', symbol: 'TSTB', side: 'sell', quantity_delta: -5, fill_price: 182, traded_on: '2026-12-14' })], line);
    expect(placed).toBe(2);
    expect(pins).toEqual([
      { kind: 'buy', at: 0, title: 'Bought · 1 Dec 2026', detail: '20 TSTA at US$131.80' },
      { kind: 'sell', at: 9, title: 'Sold · 14 Dec 2026', detail: '5 TSTB at US$182.00' },
    ]);
    expect(notes).toEqual(['Your line follows what you hold now, so a sale is marked but does not move it.']);
  });

  it('leaves out an undone trade, and says how many have no day', () => {
    const { pins, placed, notes } = tradeMarks([trade({ status: 'undone' }), trade({ id: 'log-2', traded_on: null }), trade({ id: 'log-3', traded_on: '2026-11-01' })], line);
    expect(pins).toEqual([]);
    expect(placed).toBe(0);
    expect(notes).toEqual(['1 trade has no day saved, so it has no mark.']);
  });

  it('never puts two marks within a finger of each other: the newest wins, and it says so', () => {
    const { pins, placed, notes } = tradeMarks([trade({ traded_on: '2026-12-08' }), trade({ id: 'log-2', traded_on: '2026-12-09' })], line);
    expect(placed).toBe(2);
    expect(pins.map(({ at }) => at)).toEqual([6]);
    expect(notes).toEqual(['1 of these has no mark, because another mark is too close.']);
  });
});
