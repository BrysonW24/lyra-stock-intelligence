/** The hours a price level is read at, against the scanner's own (workers/stock_scanner/market_hours.py bar_end). */
import { describe, expect, it } from 'vitest';
import { closeOfBar, levelCheck, nextClose } from '@/lib/level-check';

const at = (iso: string) => Date.parse(iso);

describe('the close of an hourly bar', () => {
  it.each([
    ['NVDA', '2026-12-30T14:30:00Z', '2026-12-30T15:30:00.000Z', 'the first hour in New York'],
    ['NVDA', '2026-12-30T20:30:00Z', '2026-12-30T21:00:00.000Z', 'the last bar ends with the market'],
    ['NVDA', '2026-12-24T17:30:00Z', '2026-12-24T18:00:00.000Z', 'a short day ends at 1pm'],
    ['NVDA', '2026-07-15T13:30:00Z', '2026-07-15T14:30:00.000Z', 'summer time'],
    ['BHP.AX', '2026-12-29T23:00:00Z', '2026-12-30T00:00:00.000Z', 'the first hour in Sydney'],
    ['BHP.AX', '2026-12-30T05:00:00Z', '2026-12-30T05:00:00.000Z', 'a bar stamped at the close is that close'],
    ['BHP.AX', '2026-12-24T03:00:00Z', '2026-12-24T03:10:00.000Z', 'a short day in Sydney ends at 2:10pm'],
  ])('%s %s closes at %s: %s', (symbol, start, close) => expect(closeOfBar(symbol, start)).toBe(close));

  it.each([['NVDA', '2026-12-25T15:30:00Z'], ['NVDA', '2026-12-26T15:30:00Z'], ['NVDA', '2026-12-30T12:30:00Z'], ['NVDA', '2026-12-30T22:30:00Z'], ['NVDA', 'soon'], ['NVDA', '2099-01-05T15:30:00Z']])('%s %s was in no session', (symbol, start) => expect(closeOfBar(symbol, start)).toBeNull());
});

it('goes to the next session over a night, a weekend and a holiday', () => {
  expect(nextClose('NVDA', at('2026-12-30T15:30:00Z'))).toBe('2026-12-30T16:30:00.000Z');
  // Thursday's close, then New Year's Day and a weekend.
  expect(nextClose('NVDA', at('2026-12-31T21:00:00Z'))).toBe('2027-01-04T15:30:00.000Z');
  expect(nextClose('BHP.AX', at('2026-12-30T05:00:00Z'))).toBe('2026-12-31T00:00:00.000Z');
});

describe('a level on NVDA, last read at the 11:30am close in New York', () => {
  const barAt = '2026-12-30T15:30:00Z';
  const [read, next] = ['2026-12-30T16:30:00.000Z', '2026-12-30T17:30:00.000Z'];
  const now = at('2026-12-30T17:00:00Z');

  it('says the last close and the next', () => {
    expect(levelCheck({ symbol: 'NVDA', barAt, setAt: '2026-12-01T00:00:00Z' }, now)).toEqual({ last: read, next, due: false });
    expect(levelCheck({ symbol: 'NVDA', barAt }, now)).toEqual({ last: read, next, due: false });
  });

  it('counts a level set during the hour, and not one set at or after its close', () => {
    expect(levelCheck({ symbol: 'NVDA', barAt, setAt: '2026-12-30T16:29:00Z' }, now)?.last).toBe(read);
    for (const setAt of [read, '2026-12-30T16:45:00Z']) expect(levelCheck({ symbol: 'NVDA', barAt, setAt }, now)).toEqual({ last: null, next, due: false });
  });

  it('says a passed close is not read yet, never that it is still to come', () => {
    expect(levelCheck({ symbol: 'NVDA', barAt }, at('2026-12-30T17:40:00Z'))).toEqual({ last: read, next, due: true });
  });

  it('says nothing with no bar to go by', () => {
    for (const none of [undefined, null, 'soon', '2026-12-26T15:30:00Z']) expect(levelCheck({ symbol: 'NVDA', barAt: none }, now)).toBeNull();
  });
});
