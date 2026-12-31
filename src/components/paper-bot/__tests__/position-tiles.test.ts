import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeldLine } from '@/lib/trading/account-line';
import type { AccountPosition } from '../paper-bot-types';
import { positionTile, pricedOn } from '../position-tiles';

// Made-up: 35 bought on Tue 8 Dec at US$176.90.
const held: HeldLine = {
  dates: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'],
  closes: [176, 178, 175, 179, 180.25, 181],
  buys: [{ day: '2026-12-08', quantity: 35, price: 176.9 }],
};
const position: AccountPosition = { symbol: 'NVDA', quantity: 35, avgEntryPrice: 176.9, currentPrice: 182.4, marketValue: 6384, unrealisedPnl: 180, unrealisedPnlPct: 2.9, currency: 'USD' };
const sessions = [{ market: 'US' as const, open: false, day: '2026-12-15' }];
const tile = (over: Partial<AccountPosition> = {}, given: Partial<Parameters<typeof positionTile>[1]> = {}) => positionTile({ ...position, ...over }, { sessions, held, slot: 'series-1' as never, onOpen: () => {}, ...given });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('a position\'s tile', () => {
  it('prints the share\'s change since it was bought, and draws it from the price paid to the price on the page', () => {
    const drawn = tile();
    expect(drawn).toMatchObject({ since: '+3.1%', sinceTone: 'up', price: 'US$182.40', start: 0, days: { from: '2026-12-08', to: '2026-12-15' } });
    expect(drawn.values).toHaveLength(6);
    expect(drawn.values![0]).toBeCloseTo((176 / 176.9 - 1) * 100, 6);
    // The last point is the page's own price, not the daily close of that day.
    expect(drawn.values![5]).toBeCloseTo((182.4 / 176.9 - 1) * 100, 6);
  });

  it('sets the price against the close before it, with the day it is from', () => {
    expect(tile()).toMatchObject({ day: '+1.2% on Tue', dayTone: 'up' });
    expect(tile({}, { sessions: [{ market: 'US', open: true, day: '2026-12-15' }] }).day).toBe('+1.2% today');
    vi.setSystemTime(new Date('2026-12-27T02:00:00Z'));
    expect(tile().day).toBe('+1.2% 15 Dec');
  });

  it('has its price and its change before the closes are read, and no line', () => {
    const waiting = tile({}, { held: undefined });
    expect(waiting).toMatchObject({ since: '+3.1%', price: 'US$182.40', day: 'Price 15 Dec' });
    expect(waiting.values).toBeUndefined();
    expect(waiting.note).toBeUndefined();
  });

  it('draws no line under five closes, and says why', () => {
    const young = tile({}, { sessions: [{ market: 'US', open: false, day: '2026-12-11' }] });
    expect(young.values).toBeUndefined();
    expect(young.note).toBe('Too recent for a line');
    // Bought since the last price: there is no close before it to set it against.
    expect(tile({}, { sessions: [{ market: 'US', open: false, day: '2026-12-08' }] })).toMatchObject({ note: 'Too recent for a line', day: 'Price 8 Dec' });
  });

  it('ends an old price on its own day', () => {
    const old = tile({ oldPriceDay: '2026-12-14' });
    expect(old.days).toEqual({ from: '2026-12-08', to: '2026-12-14' });
    expect(old.values).toHaveLength(5);
    expect(old.day).toBe('+1.9% on Mon');
  });

  it('prints no change for a share with no price, or one whose splits were not read', () => {
    expect(tile({ priceMissing: true })).toMatchObject({ since: 'No price yet', sinceTone: 'flat', price: '35 at US$176.90' });
    expect(tile({ priceMissing: true }).values).toBeUndefined();
    expect(tile({ priceMissing: true, splitsUnread: true }).since).toBe('Not known');
  });

  it('draws no line when the buys and the account disagree on the price paid', () => {
    expect(tile({}, { held: { ...held, buys: [{ day: '2026-12-08', quantity: 35, price: 17.69 }] } }).values).toBeUndefined();
  });
});

describe('the day a price is from', () => {
  it('is the share\'s own day where the prices on its exchange are from different days', () => {
    const mixed = [{ market: 'US' as const, open: true, day: '2026-12-15', oldest: '2026-10-26' }];
    expect(pricedOn({ ...position, priceDay: '2026-12-15' }, mixed)).toEqual({ day: '2026-12-15', open: true });
    expect(pricedOn({ ...position, priceDay: '2026-12-14' }, mixed)).toEqual({ day: '2026-12-14', open: false });
  });

  it('is not said when the account cannot tell it', () => {
    expect(pricedOn(position, [{ ...sessions[0]!, oldest: '2026-12-10' }])).toBeNull();
    expect(pricedOn(position, [{ ...sessions[0]!, undated: true }])).toBeNull();
    expect(pricedOn(position, [])).toBeNull();
    expect(pricedOn({ ...position, symbol: 'BHP.AX' }, sessions)).toBeNull();
  });
});
