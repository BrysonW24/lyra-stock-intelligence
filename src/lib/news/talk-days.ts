/**
 * How much a company is talked about, against its own usual (mockups/news-coverage-v3.html). Every figure is a count of
 * stories: nothing here reads tone, scores a name, or says the stories moved the price. What is usual, and what is not,
 * is the one rule of usual-days.ts, so every page says the same of a company.
 *
 * Used on the server only: that rule brings the themes' whole company list with it. What the browser draws is talk.ts.
 */
import { nextDay } from './story-days';
import { daysBefore, TALK_SPANS, type TalkDay } from './talk';
import { isUnusual, usualBefore, type DayCounts } from './usual-days';

/** Every day from `from` to `to`, oldest first, each against the 90 days before it. */
export function talkDays(saved: DayCounts, from: string, to: string): TalkDay[] {
  const days: TalkDay[] = [];
  for (let day = from; day <= to; day = nextDay(day)) {
    const stories = saved.get(day)?.stories ?? null;
    const usual = usualBefore(day, saved);
    days.push({ day, stories, usual, unusual: isUnusual(stories, usual) });
  }
  return days;
}

/** The last day counted, or null when nothing is. */
export const lastCounted = (saved: DayCounts): string | null => [...saved.keys()].reduce<string | null>((last, day) => (last && last >= day ? last : day), null);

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
export function talkedAbout(counts: ReadonlyMap<string, DayCounts>, day: string): TalkedName[] {
  const names = [...counts].flatMap(([symbol, saved]) => {
    const [last] = talkDays(saved, day, day);
    if (!last?.unusual) return [];
    const line = Array.from({ length: TALK_SPANS['1M'] }, (_, place) => saved.get(daysBefore(day, TALK_SPANS['1M'] - 1 - place))?.stories ?? null);
    return [{ symbol, stories: last.stories!, usual: last.usual!, line }];
  });
  const times = ({ stories, usual }: TalkedName) => stories / Math.max(1, usual);
  return names.sort((a, b) => times(b) - times(a) || a.symbol.localeCompare(b.symbol));
}

export interface GroupShare {
  /** Percent of the group's stories, most first. A story that names two of them counts once for each. */
  rows: Array<{ symbol: string; pct: number }>;
  /** Days every name in the group was read on, the only days counted. */
  days: number;
}

function sharesOn(counts: ReadonlyMap<string, DayCounts>, days: readonly string[]): GroupShare | null {
  const sums = [...counts].map(([symbol, saved]) => ({ symbol, stories: days.reduce((sum, day) => sum + saved.get(day)!.stories, 0) }));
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
export function groupShares(counts: ReadonlyMap<string, DayCounts>, from: string, to: string): { all: GroupShare; months: Array<GroupShare & { month: string }> } | null {
  const shared: string[] = [];
  for (let day = from; day <= to; day = nextDay(day)) if ([...counts.values()].every((saved) => saved.has(day))) shared.push(day);
  if (counts.size < 2 || shared.length < DAYS_FOR_SHARE) return null;
  const all = sharesOn(counts, shared);
  if (!all) return null;
  const byMonth = new Map<string, string[]>();
  for (const day of shared) byMonth.set(day.slice(0, 7), [...(byMonth.get(day.slice(0, 7)) ?? []), day]);
  const months = [...byMonth].flatMap(([month, days]) => {
    const share = days.length < DAYS_FOR_SHARE ? null : sharesOn(counts, days);
    return share ? [{ month, ...share }] : [];
  });
  return { all, months };
}
