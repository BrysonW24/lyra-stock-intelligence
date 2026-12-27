import { describe, expect, it } from 'vitest';
import { barScale, countedBars, dayBars, daysBefore, nearestStop, weekBars, type TalkDay } from '@/lib/news/talk';

/** A Wednesday. */
const LAST = '2026-12-23';
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

describe('the bars', () => {
  it('ends the last week on the last day, and gives no figure for a week with a day not read', () => {
    const days = Array.from({ length: 30 }, (_, place) => daysBefore(LAST, 29 - place)).map((day): TalkDay => ({
      day, usual: 3, unusual: day === LAST, stories: day === '2026-12-10' ? null : day === LAST ? 14 : weekend(day) ? 1 : 3,
    }));
    const weeks = weekBars(days);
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
