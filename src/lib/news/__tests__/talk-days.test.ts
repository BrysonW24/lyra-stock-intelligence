import { describe, expect, it } from 'vitest';
import { daysBefore } from '@/lib/news/talk';
import { groupShares, lastCounted, talkDays, talkedAbout } from '@/lib/news/talk-days';
import { USUAL_FROM_DAY, type DayCounts } from '@/lib/news/usual-days';

/** A Wednesday. */
const LAST = '2026-12-23';
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const saved = (rows: Array<[string, number]>): DayCounts => new Map(rows.map(([day, stories]) => [day, { stories, outlets: 1 }]));
/** `days` counted days ending the day before LAST, then LAST itself: `usual` on a weekday, 1 at a weekend. */
const counted = (usual: number, last: number, days = 90, without = ''): DayCounts => saved([
  ...Array.from({ length: days }, (_, ago) => daysBefore(LAST, days - ago)).filter((day) => day !== without).map((day): [string, number] => [day, weekend(day) ? 1 : usual]),
  [LAST, last],
]);
const on = (counts: DayCounts) => talkDays(counts, LAST, LAST)[0]!;

describe('each day against what is usual for the company', () => {
  it('goes by the one rule every page uses, and the day itself is never part of its own usual', () => {
    expect(on(counted(3, 14))).toEqual({ day: LAST, stories: 14, usual: 3, unusual: true });
    expect(on(counted(3, 900)).usual).toBe(3);
    expect([on(counted(1, 4)), on(counted(1, 5)), on(counted(3, 8)), on(counted(3, 9))].map(({ unusual }) => unusual)).toEqual([false, true, false, true]);
  });

  it('has no usual, and marks nothing, until 12 weeks are counted', () => {
    expect(USUAL_FROM_DAY).toBe(84);
    expect(on(counted(3, 50, USUAL_FROM_DAY - 2))).toMatchObject({ usual: null, unusual: false });
    expect(on(counted(3, 50, USUAL_FROM_DAY - 1))).toMatchObject({ usual: 3, unusual: true });
  });

  it('keeps a day that was not read apart from a day with no stories', () => {
    const counts = counted(3, 0, 90, '2026-12-21');
    expect(talkDays(counts, '2026-12-20', LAST).map(({ stories }) => stories)).toEqual([1, null, 3, 0]);
    expect(lastCounted(counts)).toBe(LAST);
    expect(lastCounted(new Map())).toBeNull();
  });
});

describe('names talked about more than usual', () => {
  it('puts the furthest above its own usual first, never the biggest count', () => {
    const names = talkedAbout(new Map([['AXM', counted(8, 26)], ['NWR', counted(3, 14)], ['CRV', counted(1, 9)], ['TSR', counted(2, 2)], ['NEW', counted(1, 50, 40)]]), LAST);
    expect(names.map(({ symbol, stories, usual }) => [symbol, stories, usual])).toEqual([['CRV', 9, 1], ['NWR', 14, 3], ['AXM', 26, 8]]);
    expect(names[0]!.line).toHaveLength(30);
    expect(names[0]!.line.at(-1)).toBe(9);
  });
});

describe("a name's share of a small group", () => {
  const from = daysBefore(LAST, 89);
  const flat = (stories: number, without: (day: string) => boolean = () => false) =>
    saved(Array.from({ length: 90 }, (_, ago) => daysBefore(LAST, ago)).filter((day) => !without(day)).map((day) => [day, stories]));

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
