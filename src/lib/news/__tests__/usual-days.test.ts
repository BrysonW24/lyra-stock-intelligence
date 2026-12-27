/** What is usual for a company, from its saved daily counts: the middle of 90 days, an unusual day, earlier rises and its group. */
import { describe, expect, it } from 'vitest';
import { isQuiet, nextDay, type StoryDay } from '../story-days';
import {
  besidePeers, besideWords, countsBySymbol, dayOfCounting, followed, isUnusual, isWhole, lastFullDay, moveOf, risesOf, shownDays, timesUsual, USUAL_FROM_DAY, usualBefore, usualFigure, usualProgress, withKept,
  type Beside, type DayCounts, type NameWeek, type SavedDay,
} from '../usual-days';

/** The read was on Wed 23 Dec 2026, so Tue 22 Dec is the last full day. */
const READ_DAY = '2026-12-23';
const LAST = '2026-12-22';
const back = (days: number, from = READ_DAY) => nextDay(from, -days);
/** `days` saved days to the 22nd, 3 stories on a trading day and none on another, but for those named. */
const saved = (days: number, named: Record<string, number> = {}, usual = 3): DayCounts =>
  new Map(Array.from({ length: days }, (_, at) => back(at + 1)).map((day) => [day, { stories: named[day] ?? (isQuiet(day) ? 0 : usual), outlets: 1 }]));
const keptOf = (counts: DayCounts, soFar = 2): StoryDay[] =>
  Array.from({ length: 8 }, (_, at) => back(7 - at)).map((day) => (day === READ_DAY ? { day, stories: soFar, outlets: 1, soFar: true } : { day, stories: counts.get(day)?.stories ?? 0, outlets: 1, soFar: false }));

const LOUD = { '2026-12-08': 12, '2026-12-10': 52, '2026-12-16': 28, '2026-12-22': 9 };
const EARLIER = { '2026-05-06': 30, '2026-08-04': 20, '2026-08-05': 14 };

describe('a usual day', () => {
  it('is the middle of the trading days counted in the 90 days before, so one loud day and the weekends do not move it', () => {
    expect(usualBefore(LAST, saved(120))).toBe(3);
    expect(usualBefore(LAST, saved(120, { '2026-12-10': 500, '2026-12-11': 400 }))).toBe(3);
    // The day named is not part of its own usual, and neither is one from before the 90 days.
    expect(usualBefore(LAST, new Map([...saved(120), [LAST, { stories: 900, outlets: 1 }]]))).toBe(3);
    expect(usualBefore(LAST, new Map([...saved(90), ...[...saved(200, {}, 80)].slice(95)]))).toBe(3);
  });

  it('shows from day 84 of counting, 12 weeks, and says how far along a company is until then', () => {
    expect(USUAL_FROM_DAY).toBe(84);
    expect([usualBefore(LAST, saved(83)), usualBefore(LAST, saved(84)), usualBefore(LAST, new Map())]).toEqual([null, 3, null]);
    expect([dayOfCounting(LAST, saved(20)), dayOfCounting(LAST, saved(84))]).toEqual([20, 84]);
    expect([usualProgress(null), usualProgress(20)]).toEqual(['A usual shows from day 84 of counting, which has not started.', 'A usual shows from day 84 of counting, and this is day 20.']);
  });

  it('never takes a day that was missed for a quiet one: a week of them is allowed for, and no more', () => {
    const without = (missed: number) => new Map([...saved(120)].filter((_, at) => at === 0 || at > missed));
    expect([dayOfCounting(LAST, without(7)), usualBefore(LAST, without(7))]).toEqual([84, 3]);
    expect([dayOfCounting(LAST, without(8)), usualBefore(LAST, without(8))]).toEqual([83, null]);
  });

  it('makes a day unusual at 3 times it and 5 stories, never on either alone', () => {
    expect([isUnusual(9, 3), isUnusual(8, 3), isUnusual(4, 1), isUnusual(5, 1), isUnusual(5, 0), isUnusual(null, 3), isUnusual(90, null)]).toEqual([true, false, false, true, true, false, false]);
  });

  it('is said as a plain number of times', () => {
    expect([[9, 3], [10, 3], [6, 3], [8, 3], [5, 3], [4, 3], [2, 3], [1, 3]].map(([count, usual]) => timesUsual(count!, usual!))).toEqual([
      '3 times its usual', 'over 3 times its usual', 'twice its usual', 'over twice its usual', 'above its usual', 'near its usual', 'near its usual', 'under its usual',
    ]);
    expect([timesUsual(0, 0), timesUsual(6, 0)]).toEqual(['as usual', 'usually none']);
    expect([usualFigure(3), usualFigure(2.5), usualFigure(0)]).toEqual(['3', '2 or 3', 'none']);
  });
});

describe('the days drawn', () => {
  it('is thirty days once they are saved, the last read last, with a day not read kept as not read', () => {
    const counts = new Map([...saved(120)].filter(([day]) => day !== '2026-12-02'));
    const days = shownDays(keptOf(counts), counts);
    expect([days.length, days[0]!.day, days.at(-1)!.day]).toEqual([30, '2026-11-24', READ_DAY]);
    expect(days.find((day) => day.day === '2026-12-02')).toEqual({ day: '2026-12-02', stories: null, outlets: null, soFar: false, kept: false });
    expect(days.filter((day) => day.kept)).toHaveLength(8);
    expect(lastFullDay(days)).toMatchObject({ day: LAST, stories: 3 });
  });

  it('starts where counting did, and with nothing saved is only the days whose stories are kept', () => {
    expect(shownDays(keptOf(saved(12)), saved(12))).toHaveLength(13);
    expect(shownDays(keptOf(new Map()), new Map())).toHaveLength(8);
  });

  it('takes a day whose stories are kept from the stories, so the bar, the list and the week agree', () => {
    const kept = keptOf(saved(20, { [LAST]: 11 }));
    expect(shownDays(kept, saved(20)).find((day) => day.day === LAST)!.stories).toBe(11);
    expect(withKept(saved(20), kept).get(LAST)!.stories).toBe(11);
    expect(withKept(saved(20), kept).has(READ_DAY)).toBe(false);
  });
});

describe('a rise, and the ones before it', () => {
  const counts = saved(440, { ...LOUD, ...EARLIER });
  const days = shownDays(keptOf(counts), counts);

  it('joins unusual days within 20 trading days of each other, and finds every earlier one in the past year', () => {
    expect(risesOf(days, counts, 3)).toEqual({
      now: { first: '2026-12-08', last: LAST },
      before: [{ first: '2026-05-06', last: '2026-05-06' }, { first: '2026-08-04', last: '2026-08-05' }],
    });
  });

  it('follows a rise back past the first day drawn when it began before it', () => {
    const long = saved(440, { ...LOUD, '2026-11-18': 40 });
    expect(risesOf(shownDays(keptOf(long), long), long, 3).now!.first).toBe('2026-11-18');
  });

  it('has none on the chart in an ordinary month, and none at all with no usual', () => {
    const calm = saved(440, EARLIER);
    expect(risesOf(shownDays(keptOf(calm), calm), calm, 3).now).toBeNull();
    expect(risesOf(days, counts, null)).toEqual({ now: null, before: [] });
    // A year's days start 365 back: an older rise is not in it, and one with under 12 weeks before it cannot be judged.
    expect(risesOf(shownDays(keptOf(counts), counts), saved(440, { ...LOUD, '2025-12-10': 60 }), 3).before).toEqual([]);
    expect(risesOf(shownDays(keptOf(counts), counts), saved(150, { ...LOUD, '2026-08-05': 60 }), 3).before).toEqual([]);
  });

  it('measures the price from the close before it began, for 20 trading days', () => {
    const dates = Array.from({ length: 300 }, (_, at) => back(300 - at)).filter((day) => !isQuiet(day));
    const read = { dates, closes: dates.map((day) => (day < '2026-08-04' ? 100 : 90)), lastDayFinished: true };
    const august = followed({ first: '2026-08-04', last: '2026-08-05' }, read);
    expect([august!.line[0], august!.line.length, isWhole(august)]).toEqual([0, 21, true]);
    expect(moveOf(august!)).toBeCloseTo(-10, 5);
    const now = followed({ first: '2026-12-08', last: LAST }, read);
    expect([now!.line.length, isWhole(now)]).toEqual([12, false]);
    expect(followed({ first: '2026-01-05', last: '2026-01-05' }, read)).toBeNull();
    expect(followed({ first: '2026-08-04', last: '2026-08-04' }, null)).toBeNull();
  });
});

describe('the company beside its group', () => {
  const rows = (symbol: string, usual: number, days = 100, named: Record<string, number> = {}): SavedDay[] => [...saved(days, named, usual)].map(([day, count]) => ({ symbol, day, ...count }));
  const others = countsBySymbol([...rows('AAA', 2), ...rows('BBB', 4), ...rows('CCC', 1), ...rows('DDD', 3), ...rows('EEE', 5), ...rows('NEW', 9, 30)]);
  const drawn = [back(2), back(1)];

  it('takes the three with the most stories in a usual week, and the middle of all that are counted', () => {
    const beside = besidePeers('HLVN', saved(100, LOUD), others, drawn, LAST)!;
    expect(beside.own).toEqual({ name: 'HLVN', bars: [3, 9], week: 28 + 3 + 3 + 3 + 9, usual: 15 });
    expect(beside.peers.map(({ name, week, usual }) => [name, week, usual])).toEqual([['EEE', 25, 25], ['BBB', 20, 20], ['DDD', 15, 15]]);
    expect(beside.middle).toEqual({ name: 'middle', names: 5, bars: [3, 3], week: 15, usual: 15 });
  });

  it('has nothing to say until its own 13 weeks are whole, and no middle of a handful', () => {
    expect(besidePeers('HLVN', saved(60, LOUD), others, drawn, LAST)).toBeNull();
    expect(besidePeers('HLVN', new Map([...saved(100)].filter(([day]) => day !== '2026-11-11')), others, drawn, LAST)).toBeNull();
    expect(besidePeers('HLVN', saved(100), new Map(), drawn, LAST)).toBeNull();
    expect(besidePeers('HLVN', saved(100), countsBySymbol(rows('AAA', 2)), drawn, LAST)!.middle).toBeNull();
  });

  it('answers from the weeks: this company, its peers too, or neither', () => {
    const name = (week: number, usual: number, called = 'HLVN'): NameWeek => ({ name: called, bars: [], week, usual });
    const says = (own: NameWeek, ...peers: NameWeek[]) => besideWords({ own, peers, middle: null } satisfies Beside).join(' ');
    expect(says(name(64, 17), name(9, 10), name(16, 18), name(6, 6))).toBe('This company. Its peers are near their usual');
    expect(says(name(64, 17), name(2, 10), name(16, 18))).toBe('This company. Its peers are at or under their usual');
    expect(says(name(64, 17), name(40, 10), name(16, 18), name(6, 6))).toBe('Mostly this company. 1 of its 3 peers is above its usual as well');
    expect(says(name(64, 17), name(40, 10), name(36, 18))).toBe('Its peers too. All 2 are above their usual as well');
    expect(says(name(17, 17), name(9, 10))).toBe('Neither, this week. HLVN and its peer are not above their usual');
    expect(says(name(17, 17), name(40, 10), name(9, 10))).toBe('Its peers, this week. 1 of 2 is above its usual, and HLVN is not');
  });
});
