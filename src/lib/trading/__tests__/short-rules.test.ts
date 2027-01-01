/** A pretend short's own sums, on the figures practice-account-orders-v3-b.html prints and on made-up days. */
import { describe, expect, it } from 'vitest';
import type { DayBar } from '@/lib/market/day-bars';
import { cashAfter, shortFigures, type CashRow, type ShortRow } from '../short-figures';
import { broughtIn, buyBackAt, closesAt, inLaterShares, lostAt, lostOnShorts, lostWords, mostGained, setAsideForShort, sharesToShort, shortAt, workOutShort } from '../short-rules';

const TEN = shortAt(10, 100, false);
const day = (date: string, open: number, high: number, low = open, close = open): DayBar => ({ date, close, range: { open, high, low }, sharesTraded: 1 });
/** Opened on Tuesday 8 December, after New York closed. The first whole day it counts is Wednesday. */
const SHORT = { symbol: 'NFLX', openedAt: '2026-12-08T22:00:00Z', sale: TEN };
const WED = day('2026-12-09', 104, 112, 103, 111);
const THU = day('2026-12-10', 112, 130, 111, 129);
const FRI = day('2026-12-11', 130, 139, 129, 137);
const after = (...days: DayBar[]) => workOutShort(SHORT, { days, lastDayFinished: true }, 1, new Date('2026-12-15T01:00:00Z'));

describe('the sums on the drawing', () => {
  it('sells 10 at US$99.90, brings in US$996.00 and sets aside half the sale', () => {
    expect(TEN).toMatchObject({ quantity: 10, price: 99.9, fees: 3 });
    expect([broughtIn(TEN), setAsideForShort(TEN)]).toEqual([996, 499.5]);
  });
  it('gains US$993 at the most and has lost US$2,010 at US$300 a share', () => {
    expect(mostGained(TEN)).toBe(993);
    expect(lostAt(TEN, buyBackAt(300))).toBe(2010);
  });
  it('closes itself at US$149.10, where the loss is what was set aside and a cent more is past it', () => {
    expect(closesAt(TEN)).toBe(149.1);
    expect(lostAt(TEN, buyBackAt(149.1))).toBe(499.5);
    expect(lostAt(TEN, buyBackAt(149.11))).toBeGreaterThan(499.5);
  });
  it('closes 20 at US$149.40, since one fee is spread over more shares', () => {
    expect(closesAt(shortAt(20, 100, false))).toBe(149.4);
  });
});

describe('the day it closes', () => {
  it('stays open while no day has reached its price, and says how far it looked', () => {
    expect(after(WED, THU, FRI, day('2026-12-14', 140, 149.09))).toEqual({ state: 'open', checkedTo: '2026-12-14' });
  });
  it('closes at its price on the day that reached it, for what was set aside', () => {
    const answer = after(WED, THU, FRI, day('2026-12-14', 145, 152, 144, 150));
    expect(answer).toEqual({ state: 'closed', closing: { on: '2026-12-14', at: 'price', dayPrice: 149.1, price: 149.25 } });
    expect(lostAt(TEN, 149.25)).toBe(499.5);
  });
  it('closes at the open when the day jumped past its price, and loses more than was set aside', () => {
    const answer = after(WED, THU, FRI, day('2026-12-14', 160, 165, 157, 163));
    expect(answer).toEqual({ state: 'closed', closing: { on: '2026-12-14', at: 'open', dayPrice: 160, price: 160.16 } });
    expect(lostAt(TEN, 160.16)).toBe(608.6);
    expect(lostAt(shortAt(20, 100, false), 160.16)).toBe(1211.4);
  });
  it('never pays more than the highest price of that day', () => {
    expect(after(WED, THU, FRI, day('2026-12-14', 160, 160.05))).toMatchObject({ closing: { price: 160.05 } });
  });
  it('takes the first day that reached it, whatever came later', () => {
    expect(after(WED, day('2026-12-10', 112, 150), day('2026-12-11', 170, 180))).toMatchObject({ closing: { on: '2026-12-10', at: 'price' } });
  });
  it('does not look past a day that could not be read, or at the day it was opened', () => {
    expect(after(WED, FRI, day('2026-12-14', 160, 165))).toEqual({ state: 'unread', what: { day: '2026-12-10' } });
    expect(after(day('2026-12-08', 90, 200), WED, THU, FRI, day('2026-12-14', 140, 141))).toMatchObject({ state: 'open' });
  });
  it('leaves a day still trading alone', () => {
    const now = new Date('2026-12-14T19:00:00Z');
    expect(workOutShort(SHORT, { days: [WED, THU, FRI, day('2026-12-14', 160, 165)], lastDayFinished: false }, 1, now)).toEqual({ state: 'open', checkedTo: '2026-12-11' });
  });
  it('starts after the last day an earlier visit had looked at', () => {
    expect(workOutShort({ ...SHORT, checkedTo: '2026-12-10' }, { days: [FRI, day('2026-12-14', 140, 141)], lastDayFinished: true }, 1, new Date('2026-12-15T01:00:00Z'))).toEqual({ state: 'open', checkedTo: '2026-12-14' });
  });
  it('counts in the shares of today after a split, and says nothing when the splits are not known', () => {
    expect(inLaterShares(TEN, 10)).toMatchObject({ quantity: 100, price: 9.99 });
    const days = [day('2026-12-09', 10.4, 11.2), day('2026-12-10', 11.2, 13), day('2026-12-11', 13, 13.9), day('2026-12-14', 14.5, 15.2)];
    expect(workOutShort(SHORT, { days, lastDayFinished: true }, 10, new Date('2026-12-15T01:00:00Z'))).toMatchObject({ state: 'closed', closing: { on: '2026-12-14', at: 'price' } });
    expect(workOutShort(SHORT, { days, lastDayFinished: true }, null, new Date('2026-12-15T01:00:00Z'))).toEqual({ state: 'unread', what: 'splits' });
  });
});

describe('how many shares an amount shorts', () => {
  const plain = { perUnit: 1, changes: false };
  it('is whole shares within the amount, and within what the free practice cash can back', () => {
    expect(sharesToShort(1000, 100, plain, 5000)).toBe(10);
    expect(sharesToShort(1000, 300, plain, 5000)).toBe(3);
    expect(sharesToShort(1000, 100, plain, 300)).toBe(6);
    expect(sharesToShort(500, 600, plain, 5000)).toBe(0);
  });
  it('counts the amount in the account\'s own currency', () => {
    expect(sharesToShort(1000, 100, { perUnit: 1.5, changes: true }, 5000)).toBe(6);
  });
});

const row = (over: Partial<ShortRow> = {}): ShortRow => ({ id: 'a', symbol: 'NFLX', side: 'short', quantity: 20, entry_price: 99.9, entry_time: '2026-12-08T22:00:00Z', fees: 3, exit_time: null, realised_pnl: null, ...over });
const rates = { perUnit: () => 1, used: [] };

describe('as the account counts them', () => {
  it('adds up what an open one has made and what is behind it', () => {
    const { lines, made, behind } = shortFigures([row({ quantity: 10 })], { currency: 'USD', rates, priceOf: () => 104, became: () => 1 });
    expect(lines[0]).toMatchObject({ made: -44, setAside: 499.5, closesAt: 149.1, currentPrice: 104 });
    expect([made, behind]).toEqual([-44, 455.5]);
  });
  it('has nothing left behind one that has lost more than was set aside', () => {
    expect(shortFigures([row({ quantity: 10 })], { currency: 'USD', rates, priceOf: () => 170, became: () => 1 }).behind).toBe(0);
  });
  it('says which closed themselves and which jumped', () => {
    const closed = (over: Partial<ShortRow>) => row({ quantity: 10, exit_time: '2026-12-14T21:00:00Z', exit_reason: 'short_closed_itself', ...over });
    const { ends } = shortFigures([closed({ realised_pnl: -499.5 }), closed({ id: 'b', realised_pnl: -608.6 }), closed({ id: 'c', realised_pnl: 90, exit_reason: 'short_bought_back' })], { currency: 'USD', rates, priceOf: () => 0, became: () => 1 });
    expect(ends.map(({ itself, jumped }) => [itself, jumped])).toEqual([[true, false], [true, true], [false, false]]);
  });
  it('finds the practice cash just after a short closed: US$1,100 less US$1,211.40', () => {
    const one: CashRow = { ...row(), exit_time: '2026-12-14T14:30:00Z', realised_pnl: -1211.4 };
    expect(cashAfter(one, [one], 1100, () => 1)).toBe(-111.4);
    // Shares held then had taken cash, and a sale after it does not count.
    const held: CashRow = { ...row({ id: 'h', side: 'long', quantity: 1, entry_price: 50, fees: 3 }), exit_time: '2026-12-15T14:30:00Z', realised_pnl: 500 };
    expect(cashAfter(one, [one, held], 1100, () => 1)).toBe(-164.4);
    expect(cashAfter(one, [one], 1100, () => null)).toBeNull();
  });
  it('leaves out what is still set aside for another short, and counts it once that is over', () => {
    const jumped: CashRow = { ...row({ quantity: 8 }), exit_time: '2026-12-14T14:30:00Z', realised_pnl: -700 };
    const second = (over: Partial<CashRow> = {}): CashRow => ({ ...row({ id: 'b', quantity: 8 }), ...over });
    // US$1,000 less US$700 is US$300, and US$399.60 of that is another loss's to use.
    expect(cashAfter(jumped, [jumped, second()], 1000, () => 1)).toBe(-99.6);
    expect(cashAfter(jumped, [jumped, second({ exit_time: '2026-12-16T21:00:00Z', realised_pnl: 90 })], 1000, () => 1)).toBe(-99.6);
    expect(cashAfter(jumped, [jumped, second({ exit_time: '2026-12-11T21:00:00Z', realised_pnl: 90 })], 1000, () => 1)).toBe(390);
    expect(cashAfter(jumped, [jumped, second({ entry_time: '2026-12-15T22:00:00Z' })], 1000, () => 1)).toBe(300);
  });
});

describe('the last account always says its loss', () => {
  const money = (amount: number) => `US$${amount.toFixed(2)}`;
  it('names the share, or counts the shorts, and adds up only the ones that lost', () => {
    expect(lostWords(lostOnShorts([{ symbol: 'NFLX', made: -1211.4 }, { symbol: 'AMD', made: 40 }])!, money)).toBe('Lost US$1211.40 on NFLX');
    expect(lostWords(lostOnShorts([{ symbol: 'NFLX', made: -1211.4 }, { symbol: 'AMD', made: -20 }])!, money)).toBe('Lost US$1231.40 on 2 shorts');
    expect(lostOnShorts([{ symbol: 'AMD', made: 40 }])).toBeNull();
  });
});
