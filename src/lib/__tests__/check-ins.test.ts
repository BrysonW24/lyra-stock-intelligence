/** A check-in's own sums: whose day it is, what the price did over the next 20 trading days, and when a count says little. */
import { describe, expect, it } from 'vitest';
import { afterOf, CheckInInput, checkInsFrom, closeKnownOn, closesFor, pastView, withCheckIn, type CheckIn, type DailyLine } from '@/lib/check-ins';

const DAY = 86_400_000;
/** Weekdays from Mon 2 Nov 2026, each close a dollar above the last. */
function line(count: number, over: Partial<DailyLine> = {}): DailyLine {
  const dates: string[] = [];
  for (let at = Date.parse('2026-11-02'); dates.length < count; at += DAY) {
    if (![0, 6].includes(new Date(at).getUTCDay())) dates.push(new Date(at).toISOString().slice(0, 10));
  }
  return { dates, closes: dates.map((_, place) => 100 + place), lastDayFinished: true, ...over };
}
const checkIn = (day: string, over: Partial<CheckIn> = {}): CheckIn => ({ symbol: 'NWR', day, level: 4, reason: 'demand', ...over });
const TODAY = '2026-12-23';

describe('what can be saved', () => {
  it('is a holding, a whole number from 1 to 5 and one line', () => {
    expect(CheckInInput.parse({ symbol: ' nwr ', level: 4, reason: ' data centre\n demand ' })).toEqual({ symbol: 'NWR', level: 4, reason: 'data centre demand' });
    expect(CheckInInput.safeParse({ symbol: 'NWR', level: 4, reason: '' }).success).toBe(true);
    for (const wrong of [{ level: 0 }, { level: 6 }, { level: 2.5 }, { level: '4' }, { reason: 'a'.repeat(121) }, { symbol: '' }, { symbol: '../etc' }, { day: '2026-01-01' }]) {
      expect(CheckInInput.safeParse({ symbol: 'NWR', level: 4, reason: '', ...wrong }).success).toBe(false);
    }
  });

  it('keeps one a holding a day, newest first, and leaves out a row that makes no sense', () => {
    const all = checkInsFrom([checkIn('2026-11-02'), { ...checkIn('2026-11-04'), level: 9 }, checkIn('2026-11-03'), null]);
    expect(all.map(({ day }) => day)).toEqual(['2026-11-03', '2026-11-02']);
    const changed = withCheckIn(all, checkIn('2026-11-03', { level: 1 }));
    expect(changed.map(({ day, level }) => [day, level])).toEqual([['2026-11-03', 1], ['2026-11-02', 4]]);
    expect(withCheckIn(all, checkIn('2026-11-03', { symbol: 'OAK' }))).toHaveLength(3);
  });
});

describe('what the price did next', () => {
  it('starts from the last close the reader could have known: the night before for a US share, the same day for an Australian one', () => {
    const { dates } = line(10);
    expect(dates[closeKnownOn(dates, '2026-11-05', 'NWR')]).toBe('2026-11-04');
    expect(dates[closeKnownOn(dates, '2026-11-05', 'NWR.AX')]).toBe('2026-11-05');
    // A Sunday counts from Friday's close for both.
    expect(dates[closeKnownOn(dates, '2026-11-08', 'NWR')]).toBe('2026-11-06');
    expect(dates[closeKnownOn(dates, '2026-11-08', 'NWR.AX')]).toBe('2026-11-06');
    // Before the first close, and long after the last one, there is none.
    expect(closeKnownOn(dates, '2026-11-02', 'NWR')).toBe(-1);
    expect(closeKnownOn(dates, '2026-12-23', 'NWR')).toBe(-1);
  });

  it('counts 20 trading days, and says how many have closed until then', () => {
    const on = checkIn('2026-11-03');
    expect(afterOf(on, line(21))).toEqual({ state: 'known', pct: expect.closeTo(20) });
    expect(afterOf(on, line(20))).toEqual({ state: 'waiting', done: 19 });
    // A day still trading is not a close.
    expect(afterOf(on, line(21, { lastDayFinished: false }))).toEqual({ state: 'waiting', done: 19 });
    expect(afterOf(on, null)).toEqual({ state: 'unread' });
  });
});

describe('the past check-ins', () => {
  it('says each with its figure, and never a missing one as nought', () => {
    const view = pastView([checkIn('2026-12-02', { reason: '' }), checkIn('2026-11-03', { level: 5 }), checkIn('2025-12-01')], line(25), TODAY);
    expect(view.count).toBe('3 so far');
    expect(view.rows).toEqual([
      { day: '2026-12-02', name: '2 Dec · 4 of 5', reason: 'No reason given', value: 'Not yet', tone: 'flat', note: '3 of 20 days' },
      { day: '2026-11-03', name: '3 Nov · 5 of 5', reason: 'demand', value: '+20.0%', tone: 'up', note: 'next 20 days' },
      { day: '2025-12-01', name: '1 Dec 2025 · 4 of 5', reason: 'demand', value: '-', tone: 'flat', note: 'price not read' },
    ]);
  });

  it('is too few to say until 30 have a result, then counts the rises', () => {
    const steady = line(60);
    const many = (count: number) => steady.dates.slice(1, count + 1).reverse().map((day) => checkIn(day));
    expect(pastView(many(29), steady, TODAY).sub).toBe('Too few to say');
    expect(pastView(many(30), steady, TODAY).sub).toBe('30 of 30 were followed by a rise over 20 days');
    // One still waiting does not count towards the 30.
    expect(pastView([checkIn(steady.dates[59]!), ...many(29)], steady, TODAY).sub).toBe('Too few to say');
  });

  it('marks each on the line from the first one, and gives a new one a line to sit on', () => {
    const long = line(60);
    const { chart } = pastView([checkIn(long.dates[50]!), checkIn(long.dates[11]!)], long, TODAY);
    expect(chart!.days[0]).toBe(long.dates[10]);
    expect(chart!.pins).toEqual([0, 39]);
    expect(chart!.closes[39]).toBe(long.closes[49]);
    // Two a day apart would sit on each other at this width, so the first stands for both.
    expect(pastView([checkIn(long.dates[50]!), checkIn(long.dates[12]!), checkIn(long.dates[11]!)], long, TODAY).chart!.pins).toEqual([0, 39]);
    const fresh = pastView([checkIn(long.dates[59]!)], long, TODAY).chart!;
    expect(fresh.closes).toHaveLength(30);
    expect(fresh.pins).toEqual([28]);
    expect(pastView([checkIn(TODAY)], null, TODAY).chart).toBeNull();
  });

  it('reads five years once the first check-in is older than a year of prices holds', () => {
    expect(closesFor([checkIn('2026-06-01')], TODAY)).toBe('1y');
    expect(closesFor([checkIn('2026-06-01'), checkIn('2026-01-01')], TODAY)).toBe('5y');
  });
});
