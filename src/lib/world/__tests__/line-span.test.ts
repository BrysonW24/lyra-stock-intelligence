/**
 * The periods a page offers for a line of recorded closes. Lyra's record goes back about six months, so a period is
 * offered only where the record reaches it, and a line never claims days it does not hold.
 */
import { describe, expect, it } from 'vitest';
import { changeOverLine, footDaysOf, inPeriod, periodsOf, type ClosesLine } from '@/lib/world/line-span';

/** One close a calendar day from `first`, rising by one each day from 100. */
function line(first: string, count: number): ClosesLine {
  const start = Date.parse(`${first}T00:00:00Z`);
  const days = Array.from({ length: count }, (_, place) => new Date(start + place * 86_400_000).toISOString().slice(0, 10));
  return { days, closes: days.map((_, place) => 100 + place) };
}

describe('periodsOf', () => {
  it('offers a month, three months and Max where the record runs past three months', () => {
    expect(periodsOf(line('2026-08-20', 126))).toEqual(['1M', '3M', 'Max']);
  });

  it('offers only what the record reaches', () => {
    // 60 days: a month is covered, three months are not, and Max is the rest.
    expect(periodsOf(line('2026-10-25', 60))).toEqual(['1M', 'Max']);
    // 20 days: no named period is covered, so the whole record is the one choice.
    expect(periodsOf(line('2026-12-04', 20))).toEqual(['Max']);
    // Exactly 92 days back: three months is the whole record, so Max would say nothing more.
    expect(periodsOf(line('2026-09-22', 93))).toEqual(['1M', '3M']);
  });

  it('offers nothing for a line that cannot be drawn', () => {
    expect(periodsOf(line('2026-12-23', 1))).toEqual([]);
    expect(periodsOf({ days: [], closes: [] })).toEqual([]);
  });
});

describe('inPeriod', () => {
  const whole = line('2026-08-20', 126);

  it('counts back from the last day of the line, not from today', () => {
    const month = inPeriod(whole, '1M');
    expect(month.days[0]).toBe('2026-11-22');
    expect(month.days.at(-1)).toBe('2026-12-23');
    expect(month.closes).toHaveLength(month.days.length);
    expect(inPeriod(whole, '3M').days[0]).toBe('2026-09-22');
  });

  it('hands back the whole record for Max, and for a period the record does not reach', () => {
    expect(inPeriod(whole, 'Max')).toEqual(whole);
    const short = line('2026-12-04', 20);
    expect(inPeriod(short, '3M')).toEqual(short);
  });
});

describe('changeOverLine', () => {
  it('is the last close against the first, in percent', () => {
    expect(changeOverLine({ days: ['2026-12-22', '2026-12-23'], closes: [200, 210] })).toBeCloseTo(5, 6);
    expect(changeOverLine({ days: ['2026-12-22', '2026-12-23'], closes: [200, 190] })).toBeCloseTo(-5, 6);
  });

  it('is not known for one close, or a first close that is not a price', () => {
    expect(changeOverLine({ days: ['2026-12-23'], closes: [200] })).toBeNull();
    expect(changeOverLine({ days: ['2026-12-22', '2026-12-23'], closes: [0, 200] })).toBeNull();
  });
});

describe('footDaysOf', () => {
  it('names the first, middle and last day', () => {
    expect(footDaysOf(inPeriod(line('2026-08-20', 126), '3M'))).toEqual(['22 Sep', '7 Nov', '23 Dec']);
  });

  it('names two days for a line of under ten, and none for a line that cannot be drawn', () => {
    expect(footDaysOf(line('2026-12-17', 7))).toEqual(['17 Dec', '23 Dec']);
    expect(footDaysOf(line('2026-12-23', 1))).toEqual([]);
  });

  it('says the year on the first day of a line that runs into the next', () => {
    expect(footDaysOf(line('2026-12-10', 40))).toEqual(['10 Dec 2026', '30 Dec', '18 Jan']);
  });
});
