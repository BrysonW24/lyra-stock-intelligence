/**
 * What is usual for a company, from the count saved for it each day (company_story_days, migration 162), and what
 * followed when its stories rose before (mockups/holding-bad-press-v4-pictures.html, pictures 1, 2, 6, 7, 8 and 10).
 *
 * A usual day is the middle count of the US trading days in the 90 days before. An unusual day has at least 5 stories
 * and at least 3 times that. A day with no saved count was not read: it is never taken for a quiet one. Counts only:
 * nothing here reads tone, and nothing says the stories moved the price.
 */
import type { Closes } from '@/components/tickers/how-it-is-doing';
import { finished, placeAt } from '@/components/tickers/how-it-is-doing';
import { tradingDaysBetween } from '@/lib/market-calendar';
import { median, WEEKS_FOR_USUAL } from './against-usual';
import { isQuiet, LOUD_FROM, nextDay, type StoryDay } from './story-days';

/** The days drawn once enough are saved. */
export const DAYS_SHOWN = 30;
/** How far back a usual day looks. */
export const USUAL_OVER_DAYS = 90;
/** The day of counting a usual shows from, 12 weeks: the one number for every page that says what is usual for a company. */
export const USUAL_FROM_DAY = WEEKS_FOR_USUAL * 7;
/** An unusual day has at least this many times the usual, and at least `LOUD_FROM` stories. */
export const UNUSUAL_TIMES = 3;
/** How many trading days a rise is followed for. Unusual days closer together than this are one rise. */
export const FOLLOWED_DAYS = 20;
/** Earlier rises are looked for this far back. */
export const YEAR_DAYS = 365;
/** From this share of its usual a week is called above it, and under the second it is called under it. */
const ABOVE = 1.5;
const UNDER = 0.5;
/** The other names a company is set beside, and the fewest a group's middle is worked out from. */
const PEERS = 3;
const NAMES_FOR_MIDDLE = 5;

/** One saved row. */
export interface SavedDay {
  symbol: string;
  /** YYYY-MM-DD in New York. */
  day: string;
  stories: number;
  outlets: number;
}
/** One company's saved days, by day. */
export type DayCounts = ReadonlyMap<string, { stories: number; outlets: number }>;

/** A day of the chart. `stories` is null for a day that was not read; `kept` is whether its stories can still be listed. */
export interface ShownDay {
  day: string;
  stories: number | null;
  outlets: number | null;
  soFar: boolean;
  kept: boolean;
}

export function countsBySymbol(rows: readonly SavedDay[]): Map<string, DayCounts> {
  const found = new Map<string, Map<string, { stories: number; outlets: number }>>();
  for (const { symbol, day, stories, outlets } of rows) {
    const own = found.get(symbol) ?? new Map<string, { stories: number; outlets: number }>();
    own.set(day, { stories, outlets });
    found.set(symbol, own);
  }
  return found;
}

/** The saved days with the days counted from the stories themselves over them, so the bars, the list and the week agree. The day that was not over is left out. */
export function withKept(saved: DayCounts, kept: readonly StoryDay[]): DayCounts {
  return new Map([...saved, ...kept.filter((day) => !day.soFar).map((day) => [day.day, { stories: day.stories, outlets: day.outlets }] as const)]);
}

/** Thirty days to the last read, from the first of them that was counted. With nothing saved it is the days whose stories are kept. */
export function shownDays(kept: readonly StoryDay[], saved: DayCounts): ShownDay[] {
  const last = kept.at(-1)?.day;
  if (!last) return [];
  const own = new Map(kept.map((day) => [day.day, day]));
  const days = Array.from({ length: DAYS_SHOWN }, (_, at): ShownDay => {
    const day = nextDay(last, at - DAYS_SHOWN + 1);
    const read = own.get(day);
    if (read) return { ...read, kept: true };
    const count = saved.get(day);
    return { day, stories: count?.stories ?? null, outlets: count?.outlets ?? null, soFar: false, kept: false };
  });
  return days.slice(days.findIndex((day) => day.stories !== null));
}

/** The days that were read, as the counting of a rise takes them. */
export const readDays = (days: readonly ShownDay[]): StoryDay[] =>
  days.flatMap(({ day, stories, outlets, soFar }) => (stories === null ? [] : [{ day, stories, outlets: outlets ?? 0, soFar }]));

/** The last full trading day that was read. */
export const lastFullDay = (days: readonly ShownDay[]): StoryDay | null => readDays(days).filter((day) => !day.soFar && !isQuiet(day.day)).at(-1) ?? null;

/** Which day of counting `day` is for a company: itself, and the days counted in the 90 before it. A day that was missed is not one. */
export function dayOfCounting(day: string, saved: DayCounts): number {
  const from = nextDay(day, -USUAL_OVER_DAYS);
  return [...saved.keys()].filter((one) => one >= from && one < day).length + 1;
}

/** How far along a company with no usual is, in the one sentence every page says. Null when nothing is saved for it. */
export const usualProgress = (now: number | null) => `A usual shows from day ${USUAL_FROM_DAY} of counting, ${now === null ? 'which has not started' : `and this is day ${now}`}.`;

/** A company's usual day before `day`: the middle of the trading days counted in the 90 days before it. Null until day 84 of counting. */
export function usualBefore(day: string, saved: DayCounts): number | null {
  if (dayOfCounting(day, saved) < USUAL_FROM_DAY) return null;
  const from = nextDay(day, -USUAL_OVER_DAYS);
  const counted = [...saved].filter(([one]) => one >= from && one < day && !isQuiet(one)).map(([, { stories }]) => stories);
  return median(counted);
}

export const isUnusual = (stories: number | null, usual: number | null) => stories !== null && usual !== null && stories >= LOUD_FROM && stories >= UNUSUAL_TIMES * usual;

/** Unusual days that belong together: each within `FOLLOWED_DAYS` trading days of the one before it. */
export interface Rise {
  first: string;
  last: string;
}

/**
 * Every rise in the past year, and the one on the chart. A day on the chart is held against the one usual the chart
 * draws, so its colour and its rise always agree; an earlier day is held against the 90 days before it.
 */
export function risesOf(days: readonly ShownDay[], saved: DayCounts, usual: number | null): { now: Rise | null; before: Rise[] } {
  if (usual === null || days.length === 0) return { now: null, before: [] };
  const start = days[0]!.day;
  const from = nextDay(days.at(-1)!.day, -YEAR_DAYS);
  const earlier = [...saved].filter(([day, { stories }]) => day >= from && day < start && stories >= LOUD_FROM && isUnusual(stories, usualBefore(day, saved))).map(([day]) => day).sort();
  const shown = days.filter((day) => isUnusual(day.stories, usual)).map((day) => day.day);
  const rises: Rise[] = [];
  for (const day of [...earlier, ...shown]) {
    const open = rises.at(-1);
    if (open && tradingDaysBetween(open.last, day, 'US') <= FOLLOWED_DAYS) open.last = day;
    else rises.push({ first: day, last: day });
  }
  const now = (rises.at(-1)?.last ?? '') >= start ? rises.pop()! : null;
  return { now, before: rises };
}

/** The price after a rise began, in percent from the close before it, one figure a trading day: the first is nought. */
export interface Followed {
  first: string;
  line: number[];
}

/** Null when its closes do not reach back past the day before, or stop there. */
export function followed(rise: Rise, read: Closes | null): Followed | null {
  if (!read) return null;
  const { dates, closes } = finished(read);
  const start = placeAt(dates, nextDay(rise.first, -1));
  const base = closes[start];
  if (!base) return null;
  const line = closes.slice(start, start + FOLLOWED_DAYS + 1).map((close) => (close / base - 1) * 100);
  return line.length > 1 ? { first: rise.first, line } : null;
}
/** A rise followed for all of its days, so it can be set beside another. */
export const isWhole = (one: Followed | null): one is Followed => one?.line.length === FOLLOWED_DAYS + 1;
export const moveOf = ({ line }: Followed) => line.at(-1)!;

/** One name's bars, its stories this week and its usual week. */
export interface NameWeek {
  name: string;
  bars: Array<number | null>;
  week: number;
  usual: number;
}

export interface Beside {
  own: NameWeek;
  /** The others of its group with the most stories in a usual week, at most three. */
  peers: NameWeek[];
  /** The middle of its group, where enough of it is counted, and how many names that is. */
  middle: (NameWeek & { names: number }) | null;
}

/** Seven days ending on `to`, and the middle of the 12 weeks before, as the stock page's "News this week" counts them. Null with a day missing. */
function weekOf(saved: DayCounts, to: string): { week: number; usual: number } | null {
  const weeks = Array.from({ length: WEEKS_FOR_USUAL + 1 }, (_, week) => {
    const days = Array.from({ length: 7 }, (_, at) => saved.get(nextDay(to, -(week * 7 + at)))?.stories);
    return days.every((stories) => stories !== undefined) ? days.reduce((sum: number, stories) => sum + stories!, 0) : null;
  });
  const [week, ...before] = weeks;
  const counted = before.filter((count) => count !== null);
  return week === null || week === undefined || counted.length < WEEKS_FOR_USUAL ? null : { week, usual: median(counted) };
}

/** A company beside others of its group over the days drawn. Null until its own 13 weeks and one other's are all counted. */
export function besidePeers(symbol: string, saved: DayCounts, others: ReadonlyMap<string, DayCounts>, days: readonly string[], to: string): Beside | null {
  const read = (name: string, counts: DayCounts): NameWeek[] => {
    const week = weekOf(counts, to);
    return week ? [{ name, bars: days.map((day) => counts.get(day)?.stories ?? null), ...week }] : [];
  };
  const [own] = read(symbol, saved);
  const names = [...others].filter(([name]) => name !== symbol).flatMap(([name, counts]) => read(name, counts))
    .sort((a, b) => b.usual - a.usual || a.name.localeCompare(b.name));
  if (!own || names.length === 0) return null;
  const middle = names.length < NAMES_FOR_MIDDLE ? null : {
    name: 'middle',
    names: names.length,
    bars: days.map((_, at) => { const that = names.flatMap(({ bars }) => bars[at] ?? []); return that.length > 0 ? median(that) : null; }),
    week: median(names.map(({ week }) => week)),
    usual: median(names.map(({ usual }) => usual)),
  };
  return { own, peers: names.slice(0, PEERS), middle };
}

const above = ({ week, usual }: NameWeek) => week >= LOUD_FROM && week >= ABOVE * usual;

/** The answer to "This company, or everyone?": what is bold, then the rest. */
export function besideWords({ own, peers }: Beside): [string, string] {
  const loud = peers.filter(above).length;
  const all = peers.length;
  const one = all === 1;
  const quiet = peers.every(({ week, usual }) => week >= UNDER * usual) ? 'near' : 'at or under';
  if (above(own)) {
    if (loud === 0) return ['This company.', one ? `Its peer is ${quiet} its usual` : `Its peers are ${quiet} their usual`];
    return loud === all
      ? ['Its peers too.', one ? 'The other one is above its usual as well' : `All ${all} are above their usual as well`]
      : ['Mostly this company.', `${loud} of its ${all} peers ${loud === 1 ? 'is above its' : 'are above their'} usual as well`];
  }
  if (loud === 0) return ['Neither, this week.', `${own.name} and its ${one ? 'peer' : 'peers'} are not above their usual`];
  return ['Its peers, this week.', `${loud} of ${all} ${loud === 1 ? 'is above its' : 'are above their'} usual, and ${own.name} is not`];
}

/** A day's count against its usual: "3 times its usual", "over twice its usual", "near its usual", "usually none". */
export function timesUsual(count: number, usual: number): string {
  if (usual === 0) return count === 0 ? 'as usual' : 'usually none';
  const times = count / usual;
  if (times < 2) return times >= ABOVE ? 'above its usual' : times >= UNDER ? 'near its usual' : 'under its usual';
  const whole = Math.floor(times);
  return `${times - whole < 0.05 ? '' : 'over '}${whole === 2 ? 'twice' : `${whole} times`} its usual`;
}

/** A usual as a figure: "3", "2 or 3" for a middle between two counts, "none". */
export const usualFigure = (usual: number) => (usual === 0 ? 'none' : Number.isInteger(usual) ? String(usual) : `${Math.floor(usual)} or ${Math.ceil(usual)}`);
