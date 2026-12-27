/**
 * How much a company is talked about, against its own usual (mockups/news-coverage-v3.html). Every figure is a count of
 * stories: nothing here reads tone, scores a name, or says the stories moved the price.
 *
 * The counts are `company_story_days`: one row a company for each New York day a read vouches for. No row means the day
 * was not read, and that is never the same as a day with no stories, so a missing day is null all the way to the screen.
 *
 * Usual is the middle weekday count of the 90 days before a day. A day is unusual from 5 stories and 3 times its usual.
 * With fewer than 30 of those 90 days read there is no usual, and no day is marked.
 */
import { MARK_STORIES, MARK_TIMES } from './words';

/** The days before a day that its usual is taken from, and how many of them must have been read. */
export const USUAL_OVER = 90;
export const READ_FOR_USUAL = 30;

/** Each span in days, ending on the last day counted. A year is whole weeks, because it is drawn by the week. */
export const TALK_SPANS = { '1M': 30, '3M': 90, '1Y': 364 } as const;
export type TalkSpan = keyof typeof TALK_SPANS;

/** One row of `company_story_days`. */
export interface CountedDay {
  /** YYYY-MM-DD in New York. */
  day: string;
  stories: number;
}

export interface TalkDay {
  day: string;
  /** Null for a day that was not read. */
  stories: number | null;
  /** Null with too few days read before it. */
  usual: number | null;
  unusual: boolean;
}

const DAY_MS = 86_400_000;
const numberOf = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayOf = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
/** 1 January 1970 was a Thursday. */
const isWeekday = (number: number) => ![0, 6].includes((((number + 4) % 7) + 7) % 7);

export const daysBefore = (day: string, by: number) => dayOf(numberOf(day) - by);

function middle(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(half)]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

const byNumber = (counted: readonly CountedDay[]) => new Map(counted.map((row) => [numberOf(row.day), row.stories]));

function usualBefore(held: ReadonlyMap<number, number>, day: number): number | null {
  let read = 0;
  const weekdays: number[] = [];
  for (let before = day - USUAL_OVER; before < day; before += 1) {
    const stories = held.get(before);
    if (stories === undefined) continue;
    read += 1;
    if (isWeekday(before)) weekdays.push(stories);
  }
  return read < READ_FOR_USUAL ? null : middle(weekdays);
}

export const isUnusual = (stories: number | null, usual: number | null) => stories !== null && usual !== null && stories >= MARK_STORIES && stories >= MARK_TIMES * usual;

/** Every day from `from` to `to`, oldest first, each against the 90 days before it. */
export function talkDays(counted: readonly CountedDay[], from: string, to: string): TalkDay[] {
  const held = byNumber(counted);
  const days: TalkDay[] = [];
  for (let day = numberOf(from), last = numberOf(to); day <= last; day += 1) {
    const stories = held.get(day) ?? null;
    const usual = usualBefore(held, day);
    days.push({ day: dayOf(day), stories, usual, unusual: isUnusual(stories, usual) });
  }
  return days;
}

/** The last day counted, or null when nothing is. */
export const lastCounted = (counted: readonly CountedDay[]) => counted.reduce<string | null>((last, row) => (last && last >= row.day ? last : row.day), null);

/** How many of the 90 days before `day` were read: said while there is no usual yet. */
export const readBefore = (counted: readonly CountedDay[], day: string) => counted.filter((row) => row.day < day && row.day >= daysBefore(day, USUAL_OVER)).length;

/** One bar of the picture: a day, or a week of them. */
export interface TalkBar {
  from: string;
  to: string;
  /** Null for a bar with a day that was not read: half a week's count would pass for a quiet week. */
  stories: number | null;
  /** An unusual day, or a week with one in it. */
  loud: boolean;
}

export const dayBars = (days: readonly TalkDay[]): TalkBar[] => days.map(({ day, stories, unusual }) => ({ from: day, to: day, stories, loud: unusual }));

/** Sevens that end on the last day, so the last week is always a whole one. Days left over at the start are dropped. */
export function weekBars(days: readonly TalkDay[]): TalkBar[] {
  const bars: TalkBar[] = [];
  for (let end = days.length; end >= 7; end -= 7) {
    const week = days.slice(end - 7, end);
    const whole = week.every(({ stories }) => stories !== null);
    bars.unshift({ from: week[0]!.day, to: week[6]!.day, stories: whole ? week.reduce((sum, { stories }) => sum + (stories ?? 0), 0) : null, loud: week.some(({ unusual }) => unusual) });
  }
  return bars;
}

const BAR_STEPS = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];

/** Three gridlines from nought, with room over the tallest bar for its count: 20, 10 and 0 under a top of 30. */
export function barScale(most: number): { marks: number[]; top: number } {
  const step = BAR_STEPS.find((size) => most <= size * 2.4) ?? Math.ceil(most / 2.4);
  return { marks: [step * 2, step, 0], top: step * 3 };
}

/** The place in `stops` nearest to a bar, for a tap: the later one of two as near. */
export function nearestStop(stops: readonly number[], bar: number): number {
  let found = 0;
  stops.forEach((stop, place) => {
    if (Math.abs(stop - bar) <= Math.abs(stops[found]! - bar)) found = place;
  });
  return found;
}

/**
 * The loud bars whose count is printed over them, by place: the tallest first, and none so near another that the two
 * would sit on each other. The picked bar has its own label, so it always keeps its room. `apart` is in percent of the width.
 */
export function countedBars(bars: readonly TalkBar[], picked: number | null, apart = 8): number[] {
  const at = (place: number) => ((place + 0.5) / bars.length) * 100;
  const kept = picked === null ? [] : [picked];
  const loud = bars.flatMap((bar, place) => (bar.loud && bar.stories !== null && place !== picked ? [place] : []));
  for (const place of loud.sort((a, b) => bars[b]!.stories! - bars[a]!.stories! || b - a)) if (kept.every((other) => Math.abs(at(other) - at(place)) >= apart)) kept.push(place);
  return kept.filter((place) => place !== picked).sort((a, b) => a - b);
}

/** The usual as a figure: "3", or "2 or 3" where the middle falls between two counts. */
export const usualFigure = (usual: number) => (Number.isInteger(usual) ? String(usual) : `${Math.floor(usual)} or ${Math.ceil(usual)}`);

export interface TalkedName {
  symbol: string;
  stories: number;
  usual: number;
  /** The last 30 days' counts, oldest first, null where a day was not read. */
  line: Array<number | null>;
}

/**
 * The names whose `day` is unusual, furthest above their own usual first. Never by the count itself, so a big company
 * does not fill the list every day.
 */
export function talkedAbout(counts: ReadonlyMap<string, readonly CountedDay[]>, day: string): TalkedName[] {
  const names: TalkedName[] = [];
  for (const [symbol, counted] of counts) {
    const line = talkDays(counted, daysBefore(day, TALK_SPANS['1M'] - 1), day);
    const last = line.at(-1)!;
    if (last.unusual) names.push({ symbol, stories: last.stories!, usual: last.usual!, line: line.map(({ stories }) => stories) });
  }
  const times = ({ stories, usual }: TalkedName) => stories / Math.max(1, usual);
  return names.sort((a, b) => times(b) - times(a) || a.symbol.localeCompare(b.symbol));
}

export interface GroupShare {
  /** Percent of the group's stories, most first. A story that names two of them counts once for each. */
  rows: Array<{ symbol: string; pct: number }>;
  /** Days every name in the group was read on, the only days counted. */
  days: number;
}

function sharesOn(counts: ReadonlyMap<string, ReadonlyMap<number, number>>, days: readonly number[]): GroupShare | null {
  const sums = [...counts].map(([symbol, held]) => ({ symbol, stories: days.reduce((sum, day) => sum + held.get(day)!, 0) }));
  const total = sums.reduce((sum, { stories }) => sum + stories, 0);
  if (total === 0) return null;
  return { days: days.length, rows: sums.map(({ symbol, stories }) => ({ symbol, pct: (stories / total) * 100 })).sort((a, b) => b.pct - a.pct || a.symbol.localeCompare(b.symbol)) };
}

/** Under this many days read for every name, a share says more about which days were read than about the names. */
export const DAYS_FOR_SHARE = 10;

/**
 * Each name's share of a group's stories from `from` to `to`, and month by month. Only days every name was read on are
 * counted, so a name with a gap is not made small by it. Null with too few such days, or no stories.
 */
export function groupShares(counts: ReadonlyMap<string, readonly CountedDay[]>, from: string, to: string): { all: GroupShare; months: Array<GroupShare & { month: string }> } | null {
  const held = new Map([...counts].map(([symbol, counted]) => [symbol, byNumber(counted)]));
  const shared: number[] = [];
  for (let day = numberOf(from), last = numberOf(to); day <= last; day += 1) if ([...held.values()].every((own) => own.has(day))) shared.push(day);
  if (held.size < 2 || shared.length < DAYS_FOR_SHARE) return null;
  const all = sharesOn(held, shared);
  if (!all) return null;
  const byMonth = new Map<string, number[]>();
  for (const day of shared) {
    const month = dayOf(day).slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), day]);
  }
  const months = [...byMonth].flatMap(([month, days]) => {
    const share = days.length < DAYS_FOR_SHARE ? null : sharesOn(held, days);
    return share ? [{ month, ...share }] : [];
  });
  return { all, months };
}
