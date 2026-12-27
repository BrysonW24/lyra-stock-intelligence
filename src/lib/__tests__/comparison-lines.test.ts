/** The chosen names of Comparison Lab as lines on one chart, each a percent from the same day. */
import { describe, expect, it } from 'vitest';
import { compareFootDays, compareLines } from '@/lib/comparison-lines';

/** Weekdays ending on `end`, oldest first. */
function weekdays(count: number, end = '2026-12-23'): string[] {
  const days: string[] = [];
  const day = new Date(`${end}T12:00:00Z`);
  while (days.length < count) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) days.unshift(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return days;
}
const series = (closes: number[], end?: string) => ({ dates: weekdays(closes.length, end), closes });
/** A hundred sessions that rise by `step` a day from `start`. */
const rising = (start: number, step: number, count = 100) => series(Array.from({ length: count }, (_, i) => start + i * step));

describe('the lines of the chosen names', () => {
  it('measures every name from the same day, the last close on or before the start of the period', () => {
    const read = compareLines(['AAA', 'BBB'], { AAA: rising(100, 1), BBB: rising(200, 1) }, '1M');
    // One month back from Wed 23 Dec is Mon 23 Nov, which traded: the period is measured from that close.
    expect(read!.days[0]).toBe('2026-11-23');
    expect(read!.days[read!.days.length - 1]).toBe('2026-12-23');
    const [a, b] = read!.lines;
    expect(a!.points[0]).toBe(0);
    expect(b!.points[0]).toBe(0);
    // 22 sessions on: 177 to 199, and 277 to 299.
    expect(a!.changePct).toBeCloseTo((199 / 177 - 1) * 100, 6);
    expect(b!.changePct).toBeCloseTo((299 / 277 - 1) * 100, 6);
    expect(read!.lines.map((line) => line.late)).toEqual([false, false]);
  });

  it('starts on the close before a start day nothing traded on, so the first session inside is in the figure', () => {
    // A record ending Tue 22 Dec: a month before is Sun 22 Nov, so the period is measured from Fri 20 Nov's close.
    const read = compareLines(['AAA'], { AAA: series(Array.from({ length: 100 }, (_, i) => 100 + i), '2026-12-22') }, '1M');
    expect(read!.days[0]).toBe('2026-11-20');
    expect(read!.days[1]).toBe('2026-11-23');
    expect(read!.lines[0]!.points[0]).toBe(0);
  });

  it('draws a name with a short record from its first stored day, and says it started late', () => {
    const read = compareLines(['AAA', 'NEW'], { AAA: rising(100, 1), NEW: series([50, 51, 52, 53, 54]) }, '3M');
    const fresh = read!.lines.find((line) => line.symbol === 'NEW')!;
    expect(fresh.late).toBe(true);
    expect(fresh.from).toBe('2026-12-17');
    // Nothing is drawn for it before its first close, and its percent is from that close.
    expect(fresh.points.slice(0, 3)).toEqual([null, null, null]);
    expect(fresh.changePct).toBeCloseTo(8, 6);
    expect(read!.lines.find((line) => line.symbol === 'AAA')!.late).toBe(false);
  });

  it('does not call a line late for a name whose last close is a session behind', () => {
    const behind = series(Array.from({ length: 100 }, (_, i) => 10 + i * 0.1), '2026-12-22');
    const read = compareLines(['AAA', 'ASX'], { AAA: rising(100, 1), ASX: behind }, '1M');
    expect(read!.days[read!.days.length - 1]).toBe('2026-12-23');
    expect(read!.lines.map((line) => line.late)).toEqual([false, false]);
    // Its last close is held over the day it has not traded yet.
    const line = read!.lines.find((one) => one.symbol === 'ASX')!;
    expect(line.points[line.points.length - 1]).toBe(line.points[line.points.length - 2]);
  });

  it('leaves out a name with no closes, and draws nothing when no name has any', () => {
    const read = compareLines(['AAA', 'GONE', 'ONE'], { AAA: rising(100, 1), GONE: null, ONE: series([5]) }, '1M');
    expect(read!.lines.map((line) => line.symbol)).toEqual(['AAA']);
    expect(compareLines(['GONE'], { GONE: null }, '1M')).toBeNull();
    expect(compareLines(['AAA'], null, '1M')).toBeNull();
  });

  it('holds the last close across a day one exchange did not trade', () => {
    const us = { dates: ['2026-12-21', '2026-12-22', '2026-12-23'], closes: [100, 110, 121] };
    const au = { dates: ['2026-12-21', '2026-12-23'], closes: [10, 11] };
    const read = compareLines(['US', 'AU'], { US: us, AU: au }, '1M');
    expect(read!.days).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    const line = read!.lines.find((one) => one.symbol === 'AU')!;
    expect(line.points[1]).toBe(0);
    expect(line.points[2]).toBeCloseTo(10, 6);
  });
});

describe('the days along the foot', () => {
  it('names the first, the middle and the last day', () => {
    expect(compareFootDays(weekdays(23))).toEqual(['23 Nov', '8 Dec', '23 Dec']);
  });
  it('names two for a short line, and the year where the line starts in another one', () => {
    expect(compareFootDays(['2026-12-21', '2026-12-22', '2026-12-23'])).toEqual(['21 Dec', '23 Dec']);
    expect(compareFootDays(weekdays(260))[0]).toMatch(/^\d{1,2} \w{3} 2025$/);
  });
});
