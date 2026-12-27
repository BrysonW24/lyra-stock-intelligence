import { describe, expect, it } from 'vitest';
import {
  barScale, countedBars, dayBars, daysBefore, groupShares, isUnusual, lastCounted, nearestStop, readBefore, talkDays, talkedAbout, usualFigure, weekBars, type CountedDay,
} from '@/lib/news/talk';

/** A Wednesday. */
const LAST = '2026-12-23';
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
/** `days` counted days ending the day before LAST, then LAST itself: `usual` on a weekday, 1 at a weekend. */
const counted = (usual: number, last: number, days = 90): CountedDay[] => [
  ...Array.from({ length: days }, (_, ago) => daysBefore(LAST, days - ago)).map((day) => ({ day, stories: weekend(day) ? 1 : usual })),
  { day: LAST, stories: last },
];
const on = (rows: CountedDay[], day = LAST) => talkDays(rows, day, day)[0]!;

describe('what is usual for a company, and what is not', () => {
  it('takes the middle weekday of the 90 days before, so a weekend never lowers it', () => {
    expect(on(counted(3, 14))).toEqual({ day: LAST, stories: 14, usual: 3, unusual: true });
    // The day itself is never part of its own usual.
    expect(on(counted(3, 900)).usual).toBe(3);
  });

  it('marks a day only from 5 stories and 3 times its usual', () => {
    expect([isUnusual(4, 1), isUnusual(5, 1), isUnusual(8, 3), isUnusual(9, 3), isUnusual(5, 0)]).toEqual([false, true, false, true, true]);
    expect([isUnusual(null, 3), isUnusual(50, null)]).toEqual([false, false]);
  });

  it('has no usual, and marks nothing, until 30 of those days are read', () => {
    expect(on(counted(3, 50, 29))).toMatchObject({ usual: null, unusual: false });
    expect(on(counted(3, 50, 30))).toMatchObject({ usual: 3, unusual: true });
    expect(readBefore(counted(3, 50, 29), LAST)).toBe(29);
  });

  it('keeps a day that was not read apart from a day with no stories', () => {
    const rows = counted(3, 0).filter(({ day }) => day !== '2026-12-21');
    expect(talkDays(rows, '2026-12-20', LAST).map(({ stories }) => stories)).toEqual([1, null, 3, 0]);
    expect(lastCounted(rows)).toBe(LAST);
    expect(lastCounted([])).toBeNull();
  });

  it('says a usual that falls between two counts as both', () => {
    expect([usualFigure(3), usualFigure(2.5)]).toEqual(['3', '2 or 3']);
  });
});

describe('the bars', () => {
  it('ends the last week on the last day, and gives no figure for a week with a day not read', () => {
    const rows = counted(3, 14, 34).filter(({ day }) => day !== '2026-12-10');
    const weeks = weekBars(talkDays(rows, daysBefore(LAST, 27), LAST));
    expect(weeks.map(({ from, to, stories }) => [from, to, stories])).toEqual([
      ['2026-11-26', '2026-12-02', 17], ['2026-12-03', '2026-12-09', 17], ['2026-12-10', '2026-12-16', null], ['2026-12-17', '2026-12-23', 28],
    ]);
    expect(weeks.map(({ loud }) => loud)).toEqual([false, false, false, true]);
  });

  it('prints round marks with room over the tallest bar', () => {
    expect(barScale(21)).toEqual({ marks: [20, 10, 0], top: 30 });
    expect(barScale(0)).toEqual({ marks: [2, 1, 0], top: 3 });
    for (const most of [1, 7, 24, 25, 99, 640, 2400, 9000]) {
      const { marks, top } = barScale(most);
      expect(top).toBeGreaterThan(most);
      expect(marks[0]! - marks[1]!).toBe(marks[1]);
    }
  });

  it('takes a tap to the nearest bar that can be picked, the later of two as near', () => {
    expect([nearestStop([3, 10], 6), nearestStop([2, 10], 6), nearestStop([2, 10], 0)]).toEqual([0, 1, 0]);
  });

  it('prints the counts of the tallest unusual bars, and never two on each other or one under the picked label', () => {
    const bars = dayBars(Array.from({ length: 90 }, (_, place) => ({ day: daysBefore(LAST, 89 - place), stories: { 30: 12, 32: 20, 70: 9, 89: 14 }[place] ?? 2, usual: 3, unusual: [30, 32, 70, 89].includes(place) })));
    expect(countedBars(bars, null)).toEqual([32, 70, 89]);
    expect(countedBars(bars, 89)).toEqual([32, 70]);
  });
});

describe('names talked about more than usual', () => {
  it('puts the furthest above its own usual first, never the biggest count', () => {
    const names = talkedAbout(new Map([['AXM', counted(8, 26)], ['NWR', counted(3, 14)], ['CRV', counted(1, 9)], ['TSR', counted(2, 2)]]), LAST);
    expect(names.map(({ symbol, stories, usual }) => [symbol, stories, usual])).toEqual([['CRV', 9, 1], ['NWR', 14, 3], ['AXM', 26, 8]]);
    expect(names[0]!.line).toHaveLength(30);
    expect(names[0]!.line.at(-1)).toBe(9);
  });
});

describe("a name's share of a small group", () => {
  const from = daysBefore(LAST, 89);
  const flat = (stories: number, without: (day: string) => boolean = () => false) =>
    Array.from({ length: 90 }, (_, ago) => daysBefore(LAST, ago)).filter((day) => !without(day)).map((day) => ({ day, stories }));

  it('is out of the days every name was read on, so a gap makes no name small', () => {
    const shares = groupShares(new Map([['NWR', flat(1)], ['AXM', flat(2)], ['CRV', flat(1, (day) => day < '2026-11-01')]]), from, LAST)!;
    expect(shares.all).toEqual({ days: 53, rows: [{ symbol: 'AXM', pct: 50 }, { symbol: 'CRV', pct: 25 }, { symbol: 'NWR', pct: 25 }] });
    expect(shares.months.map(({ month, days }) => [month, days])).toEqual([['2026-11', 30], ['2026-12', 23]]);
  });

  it('gives none with too few days read for all of them, or no stories at all', () => {
    expect(groupShares(new Map([['NWR', flat(1)], ['AXM', flat(2, (day) => day < '2026-12-15')]]), from, LAST)).toBeNull();
    expect(groupShares(new Map([['NWR', flat(0)], ['AXM', flat(0)]]), from, LAST)).toBeNull();
    expect(groupShares(new Map([['NWR', flat(1)]]), from, LAST)).toBeNull();
  });
});
