import { describe, expect, it, vi } from 'vitest';
import { heldPriceWords, markPrice, markSessions, markSourceWords, oldPriceDay } from '@/lib/mark-price';
import type { PortfolioHolding } from '@/types/scanner';

const dashboard = vi.hoisted(() => ({ signals: [{ symbol: 'NVDA', close: 180, sample: true }] as Array<{ symbol: string; close: number; sample?: boolean }> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => dashboard }));

import { withDeviceBook } from '@/lib/trading/device-book';
import { getPaperAccountSummary, recordPaperFill, withPriceSessions, type PaperAccountSummary } from '@/lib/trading/paper-account-store';
import { orderPriceFrom, orderPriceWords, rateSourceWords } from '@/lib/mark-price';

describe('markPrice', () => {
  it('is not a sample close, or a missing or bad one', () => {
    expect(markPrice({ close: 180, sample: true })).toBe(0);
    expect(markPrice(undefined)).toBe(0);
    expect(markPrice({ close: Number.NaN })).toBe(0);
    expect(markPrice({ close: 180 })).toBe(180);
  });
});

describe('paper marks', () => {
  const marked = async () => (await withDeviceBook(undefined, async () => {
    recordPaperFill({ symbol: 'NVDA', side: 'buy', quantity: 10, fillPrice: 100, simulatedFee: 0 });
    return getPaperAccountSummary();
  }))!.answer.positions;

  it('do not mark an open position to a sample close', async () => {
    const [position] = await marked();
    expect(position.currentPrice).toBe(100);
    expect(position.unrealisedPnl).toBe(0);
  });

  it('mark to a real close', async () => {
    dashboard.signals = [{ symbol: 'NVDA', close: 120 }];
    const [position] = await marked();
    expect(position.currentPrice).toBe(120);
  });
});

describe('where a marked price is from', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const us = { market: 'US', open: false, day: '2026-12-24' };
  const asx = { market: 'ASX', open: false, day: '2026-12-25' };

  it('gives a practice order the source and day of its own name, a sample as a sample, and no day it does not have', () => {
    const row = (extra: object) => ({ symbol: 'NWRB', close: 20, priceDay: '2026-12-24', priceFinal: true, ...extra });
    const words = (...signals: object[]) => orderPriceWords(orderPriceFrom({ signals } as unknown as Parameters<typeof orderPriceFrom>[0], 'NWRB'), now);
    expect(words(row({}), row({ symbol: 'HLBN', priceDay: '2026-12-21' }))).toBe("Prices: Yahoo Finance, Thursday's close");
    expect(words(row({ sample: true }))).toBe('Price: sample figures');
    expect(words(row({ priceDay: null }))).not.toMatch(/Thursday|Dec/);
    expect(words()).toBe('The day of this price was not read');
  });

  it('names each rate with the day it is from', () => {
    expect(rateSourceWords([{ from: 'USD', session: '2026-12-24' }])).toEqual(['Exchange rate for USD: Yahoo Finance, 24 Dec']);
    expect(rateSourceWords(undefined)).toEqual([]);
  });

  it('names Yahoo Finance and the one close every name shares', () => {
    expect(markSourceWords([us], now)).toBe("Prices: Yahoo Finance, Thursday's close");
    expect(markSourceWords([{ ...us, open: true }, { ...asx, open: true }], now)).toBe('Prices: Yahoo Finance, session open');
  });
  it('names each exchange once where their closes differ', () => {
    expect(markSourceWords([us, asx], now)).toBe("Prices: Yahoo Finance, US Thursday's close, ASX Friday's close");
    expect(markSourceWords([us, { ...asx, open: true }], now)).toBe("Prices: Yahoo Finance, US Thursday's close, ASX session open");
  });
  it('gives both days when one exchange has prices from two days', () => {
    expect(markSourceWords([{ ...us, oldest: '2026-12-21' }], now)).toBe('Prices: Yahoo Finance, closes from Monday to Thursday');
    expect(markSourceWords([{ ...us, oldest: '2026-12-21' }, asx], now)).toBe("Prices: Yahoo Finance, US closes from Monday to Thursday, ASX Friday's close");
    expect(markSourceWords([{ ...us, open: true, oldest: '2026-12-21' }], now)).toBe("Prices: Yahoo Finance, session open, the oldest from Monday's close");
  });
  it('finds the older day when two marked names on one exchange were last priced on different days', () => {
    const row = (symbol: string, sessionDate: string) => ({ symbol, close: 100, sessionDate, priceFinal: true });
    const signals = [row('NVDA', '2026-12-24'), row('AMD', '2026-12-21'), row('MSFT', '2026-12-18')] as never;
    expect(markSessions({ signals, unavailable: false }, ['NVDA', 'AMD'])).toEqual([{ market: 'US', open: false, day: '2026-12-24', oldest: '2026-12-21' }]);
    expect(markSessions({ signals, unavailable: false }, ['NVDA'])).toEqual([{ market: 'US', open: false, day: '2026-12-24' }]);
  });
  it('names no day for an exchange where one marked name has none', () => {
    const signals = [{ symbol: 'NVDA', close: 100, sessionDate: '2026-12-24', priceFinal: true }, { symbol: 'AMD', close: 100 }, { symbol: 'BHP.AX', close: 40 }] as never;
    expect(markSessions({ signals, unavailable: false }, ['NVDA', 'AMD'])).toEqual([{ market: 'US', open: false, day: '2026-12-24', undated: true }]);
    expect(markSessions({ signals, unavailable: false }, ['BHP.AX'])).toEqual([{ market: 'ASX', open: false, day: '', undated: true }]);
    expect(markSourceWords([{ ...us, undated: true }], now)).toBe('Prices: Yahoo Finance, the day was not read for every price');
    expect(markSourceWords([us, { market: 'ASX', open: false, day: '', undated: true }], now)).toBe("Prices: Yahoo Finance, US Thursday's close, ASX the day was not read for every price");
  });
  it('names the older day while the exchange is open, and from a fortnight back', () => {
    const signals = [{ symbol: 'NVDA', close: 100, sessionDate: '2026-12-24', priceFinal: false }, { symbol: 'AMD', close: 100, sessionDate: '2026-12-11', priceFinal: true }] as never;
    expect(markSessions({ signals, unavailable: false }, ['NVDA', 'AMD'])).toEqual([{ market: 'US', open: true, day: '2026-12-24', oldest: '2026-12-11' }]);
  });
  it("never calls a stored scan price from the middle of a session that day's close", () => {
    const words = (lastUpdated: string, read: Date) => markSourceWords(markSessions({ signals: [{ symbol: 'NVDA', close: 100, lastUpdated }] as never, unavailable: false }, ['NVDA'], read), read);
    // Noon in New York on Wednesday, read on Friday and again twenty minutes later; then the bar that ends at the close.
    expect(words('2026-12-23T17:00:00Z', now)).toBe("Prices: Yahoo Finance, some from before Wednesday's close");
    expect(words('2026-12-23T17:00:00Z', new Date('2026-12-23T17:20:00Z'))).toBe('Prices: Yahoo Finance, session open');
    expect(words('2026-12-23T20:30:00Z', now)).toBe("Prices: Yahoo Finance, Wednesday's close");
  });
  it('says nothing when no price has a day', () => {
    expect(markSourceWords([], now)).toBeNull();
  });
});

describe('where the prices under a total of holdings are from', () => {
  // 9pm on Christmas Day in Sydney, 5am in New York: the last US session was Thursday's.
  const now = new Date('2026-12-25T10:00:00Z');
  const held = (symbol: string, over: Partial<PortfolioHolding> = {}) => ({ symbol, marketValue: 100, ...over }) as PortfolioHolding;
  const words = (...holdings: PortfolioHolding[]) => heldPriceWords(holdings, now);

  it('names the source and the close, each exchange once', () => {
    const nvda = held('NVDA', { priceBarDay: '2026-12-24', priceFinal: true });
    expect(words(nvda, held('AMD', { priceBarDay: '2026-12-24', priceFinal: true }))).toBe("Share prices: Yahoo Finance, Thursday's close");
    expect(words(nvda, held('BHP.AX', { priceBarDay: '2026-12-23', priceFinal: true }))).toBe("Share prices: Yahoo Finance, ASX Wednesday's close, US Thursday's close");
  });
  it('names the other feed when it priced a holding, and no feed that did not', () => {
    const other = held('ABC.AX', { priceSessionDate: '2026-12-24', priceSource: 'EODHD · ASX' });
    expect(words(other)).toBe("Share prices: EODHD · ASX, Thursday's close");
    expect(words(other, held('BHP.AX', { priceBarDay: '2026-12-24', priceFinal: true }))).toBe("Share prices: Yahoo Finance and EODHD · ASX, Thursday's close");
  });
  it('dates a price known by its stamp alone, and never as a close while its session is open', () => {
    expect(words(held('NVDA', { priceAsOf: '2026-12-24T18:00:00Z' }))).toBe("Share prices: Yahoo Finance, Thursday's close");
    // A stamp from a Sunday is Friday's price: when Lyra read it is not a session.
    expect(heldPriceWords([held('NVDA', { priceAsOf: '2026-12-20T18:00:00Z' })], new Date('2026-12-20T20:00:00Z'))).toBe("Share prices: Yahoo Finance, Friday's close");
    // 12:00 in New York on Wednesday.
    expect(heldPriceWords([held('NVDA', { priceAsOf: '2026-12-23T17:00:00Z' })], new Date('2026-12-23T17:20:00Z'))).toBe('Share prices: Yahoo Finance, session open');
    expect(heldPriceWords([held('NVDA', { priceBarDay: '2026-12-23', priceFinal: false })], new Date('2026-12-23T17:20:00Z'))).toBe('Share prices: Yahoo Finance, session open');
  });
  it('calls a session open only until its exchange shuts, by its own hours', () => {
    const at = (symbol: string, priceAsOf: string, read: string, over: Partial<PortfolioHolding> = {}) => heldPriceWords([held(symbol, { priceAsOf, ...over })], new Date(read));
    // 4:10pm in Sydney on Wednesday, read at 8pm.
    expect(at('BHP.AX', '2026-12-23T05:10:00Z', '2026-12-23T09:00:00Z')).toBe("Share prices: Yahoo Finance, Wednesday's close");
    // The scan's last bar of the day in New York is stamped 3:30pm, when it opened, and ends at the close.
    expect(at('NVDA', '2026-12-23T20:30:00Z', '2026-12-23T20:45:00Z')).toBe('Share prices: Yahoo Finance, session open');
    expect(at('NVDA', '2026-12-23T20:30:00Z', '2026-12-23T21:30:00Z')).toBe("Share prices: Yahoo Finance, Wednesday's close");
    // New York shut at 1pm on Christmas Eve.
    expect(at('NVDA', '2026-12-24T17:30:00Z', '2026-12-24T18:30:00Z')).toBe("Share prices: Yahoo Finance, Thursday's close");
  });
  it('distinguishes a quote, an unfinished daily read and an hourly bar stamped at the same time', () => {
    const stamp = { priceAsOf: '2026-12-23T20:30:00Z' };
    const point = held('NVDA', { ...stamp, scanned: false });
    const hourly = held('AMD', { ...stamp, scanned: true });
    const daily = held('TSM', { ...stamp, priceBarDay: '2026-12-23', priceFinal: false });
    const early = "Share prices: Yahoo Finance, some from before Wednesday's close";
    expect(words(point)).toBe(early);
    expect(words(daily)).toBe(early);
    expect(words(hourly)).toBe("Share prices: Yahoo Finance, Wednesday's close");
    expect(words(hourly, point)).toBe(early);
    expect(words(point, hourly)).toBe(early);
    expect(heldPriceWords([point], new Date('2026-12-23T20:45:00Z'))).toBe('Share prices: Yahoo Finance, session open');
    expect(words(held('NVDA', { ...point, priceSessionDate: '2026-12-23' }))).toBe("Share prices: Yahoo Finance, Wednesday's close");
  });
  it('uses the actual minute of an early close for raw quotes on both exchanges', () => {
    const on = (symbol: string, time: string) => words(held(symbol, { scanned: false, priceAsOf: `2026-12-24T${time}:00Z` }));
    const early = "Share prices: Yahoo Finance, some from before Thursday's close";
    const close = "Share prices: Yahoo Finance, Thursday's close";
    expect(on('NVDA', '17:59')).toBe(early);
    expect(on('NVDA', '18:00')).toBe(close);
    expect(on('BHP.AX', '03:09')).toBe(early);
    expect(on('BHP.AX', '03:10')).toBe(close);
  });
  it('never calls a price from the middle of a session its close', () => {
    // Noon in New York on Wednesday, read after the close and again on Friday.
    const noon = held('NVDA', { priceAsOf: '2026-12-23T17:00:00Z' });
    expect(heldPriceWords([noon], new Date('2026-12-23T21:30:00Z'))).toBe("Share prices: Yahoo Finance, some from before Wednesday's close");
    expect(words(noon)).toBe("Share prices: Yahoo Finance, some from before Wednesday's close");
    expect(words(noon, held('AMD', { priceBarDay: '2026-12-24', priceFinal: true }))).toBe('Share prices: Yahoo Finance, from Wednesday to Thursday, some from before the close');
    // 11am in New York on Thursday, with another share read in that open session.
    expect(heldPriceWords([noon, held('AMD', { priceAsOf: '2026-12-24T15:55:00Z' })], new Date('2026-12-24T16:00:00Z'))).toBe('Share prices: Yahoo Finance, session open, the oldest from Wednesday');
    // A scan row still marked open, read after its session ended.
    expect(words(held('NVDA', { priceBarDay: '2026-12-23', priceFinal: false, priceAsOf: '2026-12-23T17:00:00Z' }))).toBe("Share prices: Yahoo Finance, some from before Wednesday's close");
  });
  it('does not call an exchange open when Lyra does not hold its hours', () => {
    // Noon in London on Wednesday, read twenty minutes later and again on Friday.
    const london = held('VOD.L', { priceAsOf: '2026-12-23T12:00:00Z' });
    expect(heldPriceWords([london], new Date('2026-12-23T12:20:00Z'))).toBe('Share prices: Yahoo Finance, the day was not read for every price');
    expect(words(london)).toBe("Share prices: Yahoo Finance, Wednesday's close");
  });
  it('says so when one price has no day, gives both ends of two days, and leaves out what has no price', () => {
    const nvda = held('NVDA', { priceBarDay: '2026-12-24', priceFinal: true });
    expect(words(nvda, held('AMD'))).toBe('Share prices: Yahoo Finance, the day was not read for every price');
    expect(words(nvda, held('AMD', { priceBarDay: '2026-12-21', priceFinal: true }))).toBe('Share prices: Yahoo Finance, closes from Monday to Thursday');
    expect(words(nvda, held('BHP.AX', { marketValue: Number.NaN }))).toBe("Share prices: Yahoo Finance, Thursday's close");
    expect(words(held('BHP.AX', { marketValue: Number.NaN }))).toBeNull();
    expect(words()).toBeNull();
  });
});

describe('a price that is old', () => {
  // Tuesday 3 Nov 2026, 10am in New York. Monday 2 Nov is the last finished session.
  const now = new Date('2026-11-03T15:00:00Z');
  const row = (symbol: string, priceDay?: string, more: object = {}) => ({ symbol, close: 84.1, priceDay, ...more });

  it('gives its day once it is more than a session behind, and nothing for a newer one', () => {
    expect(oldPriceDay(row('NVDA', '2026-10-26'), now)).toBe('2026-10-26');
    expect(oldPriceDay(row('NVDA', '2026-10-30'), now)).toBe('2026-10-30');
    expect(oldPriceDay(row('NVDA', '2026-11-02'), now)).toBeNull();
    expect(oldPriceDay(row('NVDA', '2026-11-03'), now)).toBeNull();
  });

  it('gives nothing for a name with no price, a sample close, or a row with no day', () => {
    expect(oldPriceDay(undefined, now)).toBeNull();
    expect(oldPriceDay(row('NVDA', '2026-10-26', { sample: true }), now)).toBeNull();
    expect(oldPriceDay(row('NVDA', '2026-10-26', { close: 0 }), now)).toBeNull();
    expect(oldPriceDay(row('NVDA'), now)).toBeNull();
  });

  it('is put on the practice position it marks, and on no other', () => {
    const signals = [row('NVDA', '2026-10-26'), row('AMD', '2026-11-02'), row('KESTR', '2026-10-26')] as never;
    const held = (symbol: string, more: object = {}) => ({ symbol, quantity: 7, avgEntryPrice: 78.2, totalFees: 1, currentPrice: 84.1, marketValue: 588.7, unrealisedPnl: 40.3, unrealisedPnlPct: 7.4, ...more });
    const summary = { positions: [held('NVDA'), held('AMD'), held('KESTR', { priceMissing: true })] } as unknown as PaperAccountSummary;
    const dated = withPriceSessions(summary, { signals, unavailable: false }, now);
    expect(dated.positions.map((position) => position.oldPriceDay)).toEqual(['2026-10-26', undefined, undefined]);
    // The prices are not all from one day, so each says its own.
    expect(dated.positions.map((position) => position.priceDay)).toEqual(['2026-10-26', '2026-11-02', undefined]);
    const together = withPriceSessions({ positions: [held('AMD')] } as unknown as PaperAccountSummary, { signals, unavailable: false }, now);
    expect(together.positions[0]).toEqual(held('AMD'));
    // The scan could not be read: no day is said, and the account comes back as it was.
    expect(withPriceSessions(summary, { signals, unavailable: true }, now)).toBe(summary);
  });
});
