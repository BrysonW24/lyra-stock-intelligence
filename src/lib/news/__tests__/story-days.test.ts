import { describe, expect, it } from 'vitest';
import { changeOn, changeOver, daysRead, fadeOf, loudestDay, newYorkDay, outletsOf, outletsSoFar, secondRise, storiesRead, storyDays, type StoryDay, type StoryTag } from '../story-days';

/** 9:40am on Wed 23 Dec 2026 in New York. */
const READ = '2026-12-23T14:40:00Z';
const NOW = new Date('2026-12-23T15:40:00Z');
const DAYS = daysRead(READ, NOW);
let made = 0;
/** `count` different headlines from one outlet, at noon in New York that day unless told a time. */
const ran = (day: string, count: number, source = 'Wire', time = '17:00:00Z'): StoryTag[] =>
  Array.from({ length: count }, () => ({ headline: `Story ${(made += 1)}`, source, published_at: `${day}T${time}` }));
const day = (name: string, stories: number, soFar = false): StoryDay => ({ day: name, stories, outlets: 1, soFar });

describe('the days one read covers', () => {
  it('reaches seven days back and ends on the day of the read, in New York', () => {
    expect(DAYS).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
    // 1am UTC on the 24th is still the 23rd in New York, and Finnhub was asked from the 17th.
    expect(daysRead('2026-12-24T01:00:00Z', NOW)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
    expect(daysRead('not a time', NOW)).toEqual([]);
  });

  it('leaves out a day whose stories may have been cleared, so it is never drawn as a quiet one', () => {
    // Ten days before 11am on the 28th is during the 18th, which has lost its morning.
    expect(daysRead(READ, new Date('2026-12-28T16:00:00Z'))[0]).toBe('2026-12-19');
    expect(daysRead(READ, new Date('2027-01-03T16:00:00Z'))).toEqual([]);
  });

  it("puts a story on New York's day, not UTC's", () => {
    expect(newYorkDay('2026-12-23T03:30:00Z')).toBe('2026-12-22');
    expect(newYorkDay('not a time')).toBeNull();
  });
});

describe('a count a day', () => {
  it('gives a day with no story nought, since that day was read, and leaves out what no read vouches for', () => {
    const tags = [...ran('2026-12-10', 4), ...ran('2026-12-17', 2), ...ran('2026-12-17', 1, 'Ledger'), ...ran('2026-12-23', 1, 'Wire', '13:00:00Z')];
    const days = storyDays(tags, DAYS);
    expect(days.map(({ stories }) => stories)).toEqual([0, 3, 0, 0, 0, 0, 0, 1]);
    expect(days[1]).toEqual({ day: '2026-12-17', stories: 3, outlets: 2, soFar: false });
    expect(days.filter(({ soFar }) => soFar).map((one) => one.day)).toEqual(['2026-12-23']);
  });

  it('counts one headline once for each outlet, and lists the newest first', () => {
    const [one] = ran('2026-12-18', 1);
    const [later] = ran('2026-12-21', 1);
    const twice = storiesRead([one!, { ...one! }, { ...one!, source: 'Ledger' }, later!], DAYS);
    expect(twice.map(({ headline, source }) => [headline, source])).toEqual([[later!.headline, 'Wire'], [one!.headline, 'Wire'], [one!.headline, 'Ledger']]);
  });

  it('ranks outlets by stories, then by name, and counts each once as they join', () => {
    const tags = [...ran('2026-12-16', 1, 'Ward'), ...ran('2026-12-17', 2, 'Beacon'), ...ran('2026-12-18', 1, 'Ward'), ...ran('2026-12-18', 1, 'Atlas')];
    expect(outletsOf(tags)).toEqual([{ name: 'Beacon', stories: 2 }, { name: 'Ward', stories: 2 }, { name: 'Atlas', stories: 1 }]);
    expect(outletsSoFar(tags, DAYS)).toEqual([1, 2, 3, 3, 3, 3, 3, 3]);
  });
});

describe('the loudest day and what came after', () => {
  const week = [day('2026-12-16', 3), day('2026-12-17', 40), day('2026-12-18', 12), day('2026-12-19', 1), day('2026-12-20', 0), day('2026-12-21', 9), day('2026-12-22', 24), day('2026-12-23', 2, true)];

  it('takes the first of two days that tie, and none when nothing was written', () => {
    expect(loudestDay([day('2026-12-16', 5), day('2026-12-17', 5)])!.day).toBe('2026-12-16');
    expect(loudestDay([day('2026-12-16', 0)])).toBeNull();
  });

  it('finds a second rise only after a real fall, and never from a weekend being quiet', () => {
    expect(secondRise(week, week[1]!)!.day).toBe('2026-12-22');
    // Friday 40, a silent weekend, Monday 30: the stories never fell on a weekday.
    const weekend = [day('2026-12-18', 40), day('2026-12-19', 0), day('2026-12-20', 0), day('2026-12-21', 30)];
    expect(secondRise(weekend, weekend[0]!)).toBeNull();
    // The same with Christmas Day, when the market was shut.
    const christmas = [day('2026-12-24', 40), day('2026-12-25', 1), day('2026-12-26', 0), day('2026-12-27', 0), day('2026-12-28', 30)];
    expect(secondRise(christmas, christmas[0]!)).toBeNull();
    // From 1 to 3 is a doubling, but three stories is not a rise.
    const small = [day('2026-12-16', 8), day('2026-12-17', 1), day('2026-12-18', 3)];
    expect(secondRise(small, small[0]!)).toBeNull();
  });

  it('measures fading on the latest full trading day, never on the day still running, a weekend or a holiday', () => {
    expect(fadeOf(week, week[1]!)).toMatchObject({ state: 'fading', share: 0.6, latest: { day: '2026-12-22' } });
    expect(fadeOf(week.slice(0, 5), week[1]!)).toMatchObject({ state: 'faded', latest: { day: '2026-12-18' } });
    expect(fadeOf([day('2026-12-16', 10), day('2026-12-17', 9)], day('2026-12-16', 10))).toMatchObject({ state: 'steady' });
    // The loudest day was Friday, and only a weekend and part of Monday have followed.
    const friday = [day('2026-12-18', 40), day('2026-12-19', 1), day('2026-12-20', 0), day('2026-12-21', 2, true)];
    expect(fadeOf(friday, friday[0]!)).toEqual({ state: 'too-soon' });
    // Three stories on Christmas Day is the holiday, not a fade: the day before it is the one set beside the peak.
    const christmas = [day('2026-12-22', 40), day('2026-12-23', 38), day('2026-12-24', 36), day('2026-12-25', 3), day('2026-12-26', 1, true)];
    expect(fadeOf(christmas, christmas[0]!)).toMatchObject({ state: 'steady', latest: { day: '2026-12-24' } });
  });
});

describe('the price over the same days', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22'];
  const read = { dates, closes: [100, 110, 99, 99, 105, 200], lastDayFinished: false };
  const days = DAYS;

  it('starts from the close before the first day, keeps the close over a weekend, and ends where the closes do', () => {
    const line = changeOver(days, read)!;
    expect(line.map((value) => (value === null ? null : Math.round(value)))).toEqual([10, -1, -1, -1, -1, 5, null, null]);
  });

  it('gives no line without a close to start from, or without a read', () => {
    expect(changeOver(days, { ...read, dates: dates.slice(1), closes: read.closes.slice(1) })).toBeNull();
    expect(changeOver(days, null)).toBeNull();
  });

  it("gives one day's own change, and none for a day the market was shut or is not over", () => {
    expect(changeOn('2026-12-17', read)).toBeCloseTo(-10);
    expect(changeOn('2026-12-19', read)).toBeNull();
    expect(changeOn('2026-12-22', read)).toBeNull();
  });
});
