/**
 * One company's stories, counted by day: how many, from which outlets, and how they rose and fell
 * (mockups/holding-bad-press-v4-pictures.html, pictures 1, 2, 3, 5 and 8). Counts only: nothing here reads tone, and
 * nothing says the stories moved the price.
 *
 * Only days Lyra can vouch for are counted. Each read asks Finnhub for the seven days before it, so one read is proof
 * of those days and of its own day so far. A day is New York's, since these are US companies.
 */
import type { Closes } from '@/components/tickers/how-it-is-doing';
import { finished, placeAt } from '@/components/tickers/how-it-is-doing';
import { reportAddress } from '@/lib/market-story/distinct-reports';
import { isTradingDayOn } from '@/lib/market-calendar';

/** How far back one read reaches: `fetch_company_news(..., days=7)` in workers/intelligence_worker/main.py. */
export const DAYS_BACK = 7;
/** A story is deleted at this many days (scripts/prune-old-rows.sql), so an older day cannot be counted. */
export const DAYS_KEPT = 10;
/** Under this many stories on its loudest day, a company has no rise to follow, so those pictures are not drawn. */
export const LOUD_FROM = 5;
/** At or under this share of the loudest day, the stories have faded; at or under the second, they are fading. */
export const FADED = 0.5;
export const FADING = 0.8;

/** One stored story: a headline, who ran it and when. */
export interface StoryTag {
  ticker?: string;
  /** Only when supplied with the report. The legacy ticker map does not store a link. */
  url?: string | null;
  headline: string;
  source: string;
  published_at: string;
}

export interface StoryDay {
  /** YYYY-MM-DD in New York. */
  day: string;
  /** One headline from several outlets counts once (`countedOnce`), so there can be more outlets than stories. */
  stories: number;
  /** Different outlets that ran one that day. */
  outlets: number;
  /** The day of the last read, which was not over. */
  soFar: boolean;
}

const NEW_YORK_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The day in New York, or null for a time that cannot be read. */
export function newYorkDay(stamp: string): string | null {
  const at = new Date(stamp);
  return Number.isNaN(at.getTime()) ? null : NEW_YORK_DAY.format(at);
}

const DAY_MS = 86_400_000;
/** The day after, or `by` days after: before it with a minus. */
export const nextDay = (day: string, by = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY_MS).toISOString().slice(0, 10);
/** A weekend or a US market holiday: quiet for every company, so never a sign that one's stories fell. */
export const isQuiet = (day: string) => !isTradingDayOn(day, 'US');

/**
 * The days one read covers and Lyra still holds, oldest first. Finnhub is asked from a day in UTC, which starts the
 * evening before in New York, so that day is covered whole. The read's own day is the last one. A day that may have
 * lost stories to the nightly clear-out is left out, so after a long gap there can be none.
 */
export function daysRead(readAt: string, now: Date): string[] {
  const last = newYorkDay(readAt);
  if (!last) return [];
  const asked = nextDay(new Date(readAt).toISOString().slice(0, 10), -DAYS_BACK);
  const held = nextDay(NEW_YORK_DAY.format(now.getTime() - DAYS_KEPT * DAY_MS));
  const days: string[] = [];
  for (let day = asked > held ? asked : held; day <= last; day = nextDay(day)) days.push(day);
  return days;
}

/** A zone is required. Reject calendar overflow before Date can turn 31 November into 1 December. */
function publicationDay(stamp: string): string | null {
  if (!/^\d{4}-\d\d-\d\d[T ](?:[01]\d|2[0-3]):\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(stamp)) return null;
  const date = stamp.slice(0, 10);
  const calendar = new Date(date);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== date) return null;
  return newYorkDay(stamp);
}

/** Newest first. For copies at the same instant prefer the shorter original link. */
function storyOrder(a: StoryTag, b: StoryTag): number {
  return Date.parse(b.published_at) - Date.parse(a.published_at) ||
    a.headline.localeCompare(b.headline) || b.source.localeCompare(a.source) ||
    (a.ticker ?? '').localeCompare(b.ticker ?? '') ||
    (a.url?.length ?? 0) - (b.url?.length ?? 0) ||
    (a.url ?? '').localeCompare(b.url ?? '') || b.published_at.localeCompare(a.published_at);
}

/** Count dated reports, not events. Keep changed headlines, including corrections, on their published day. */
export function storiesRead(tags: readonly StoryTag[], read: readonly string[]): Array<StoryTag & { day: string }> {
  const days = new Set(read);
  const once = new Map<string, StoryTag & { day: string }>();
  for (const tag of tags) {
    const day = publicationDay(tag.published_at);
    if (!day || !days.has(day)) continue;
    // The stored tag has no URL. Preserve its full timestamp so two bulletins on one day can both count.
    const identity = reportAddress(tag.url)?.href ?? tag.published_at;
    const key = JSON.stringify([tag.ticker, tag.source, tag.headline, day, identity]);
    const prior = once.get(key);
    if (!prior || storyOrder(tag, prior) < 0) once.set(key, { ...tag, day });
  }
  return [...once.values()].sort(storyOrder);
}

const COPY_WINDOW_MS = 6 * 3_600_000;
const COPY_WORDS = 6;

/**
 * One day's stories with another outlet's copy of a headline left out: the rule of the saved count (migration 171) and
 * of "Most talked about" (`_is_copy` in workers/intelligence_worker/main.py). Newest first, a headline of six words or
 * more is a copy when a different outlet's, already counted, is within six hours of it. A shorter one always counts.
 * `onCopy` hears of each copy left out and the story counted in its place.
 */
export function countedOnce<T extends Pick<StoryTag, 'headline' | 'source' | 'published_at'>>(stories: readonly T[], onCopy?: (copy: T, counted: T) => void): T[] {
  const told = new Map<string, Array<{ story: T; at: number }>>();
  const order = (a: T, b: T) => Date.parse(b.published_at) - Date.parse(a.published_at) || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0);
  return [...stories].sort(order).filter((story) => {
    const { headline, source, published_at } = story;
    const title = headline.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.!]$/, '');
    if (title.split(' ').length < COPY_WORDS) return true;
    const at = Date.parse(published_at);
    const kept = told.get(title) ?? [];
    const counted = kept.find((one) => one.story.source !== source && one.at - at <= COPY_WINDOW_MS);
    if (counted) {
      onCopy?.(story, counted.story);
      return false;
    }
    told.set(title, [...kept, { story, at }]);
    return true;
  });
}

/** A figure for every day read, nought included: the read was asked about each of them. */
export function storyDays(tags: readonly StoryTag[], days: readonly string[]): StoryDay[] {
  const stories = storiesRead(tags, days);
  return days.map((day, at) => {
    const own = stories.filter((story) => story.day === day);
    return { day, stories: countedOnce(own).length, outlets: new Set(own.map((story) => story.source)).size, soFar: at === days.length - 1 };
  });
}

/** The loudest day, the first of two that tie. Null when no day had a story. */
export function loudestDay(days: readonly StoryDay[]): StoryDay | null {
  const top = days.reduce<StoryDay | null>((most, day) => (day.stories > (most?.stories ?? 0) ? day : most), null);
  return top;
}

/**
 * A second rise: after the loudest day the stories fell to half of it or less, then doubled from their lowest to at
 * least `LOUD_FROM` in a day. The highest such day, or null. A day the market was shut is no fall, so it is never the low.
 */
export function secondRise(days: readonly StoryDay[], peak: StoryDay): StoryDay | null {
  let low: number | null = null;
  let found: StoryDay | null = null;
  for (const day of days.filter((one) => one.day > peak.day)) {
    if (low !== null && low <= peak.stories * FADED && day.stories >= Math.max(LOUD_FROM, low * 2) && day.stories > (found?.stories ?? 0)) found = day;
    if (!isQuiet(day.day) && !day.soFar && !found) low = Math.min(low ?? Infinity, day.stories);
  }
  return found;
}

export interface Outlet {
  name: string;
  stories: number;
}

/** Who ran the stories, most first, then by name. */
export function outletsOf(stories: ReadonlyArray<Pick<StoryTag, 'source'>>): Outlet[] {
  const counts = new Map<string, number>();
  for (const { source } of stories) counts.set(source, (counts.get(source) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, stories: count })).sort((a, b) => b.stories - a.stories || a.name.localeCompare(b.name));
}

/** How many different outlets had run one by the end of each day. */
export function outletsSoFar(tags: readonly StoryTag[], days: readonly string[]): number[] {
  const stories = storiesRead(tags, days);
  return days.map((day) => new Set(stories.filter((story) => story.day <= day).map((story) => story.source)).size);
}

export type Fade =
  /** `share` is the latest full trading day's stories over the loudest day's. */
  | { state: 'faded' | 'fading' | 'steady'; share: number; latest: StoryDay }
  /** No full trading day has passed since the loudest day. */
  | { state: 'too-soon' };

/**
 * Whether the stories are fading: the latest full trading day beside the loudest day. The day of the last read is not
 * over, and a weekend or a market holiday is quiet for every company, so none of them is taken for a fall.
 */
export function fadeOf(days: readonly StoryDay[], peak: StoryDay): Fade {
  const latest = days.filter((day) => day.day > peak.day && !day.soFar && !isQuiet(day.day)).at(-1);
  if (!latest) return { state: 'too-soon' };
  const share = latest.stories / peak.stories;
  return { state: share <= FADED ? 'faded' : share <= FADING ? 'fading' : 'steady', share, latest };
}

/**
 * A price or an index over the same days, in percent from its last close before them. A day the market was shut keeps
 * the close before it. A day after the last finished close is null, so the line ends where the closes do. `from` is the
 * day whose close before it is nought, where that is not the first day.
 */
export function changeOver(days: readonly string[], read: Closes | null, from = days[0]): Array<number | null> | null {
  if (!read || !from) return null;
  const { dates, closes } = finished(read);
  const before = placeAt(dates, nextDay(from, -1));
  const start = closes[before];
  const last = dates.at(-1);
  if (!start || !last) return null;
  const line = days.map((day) => { const close = day > last ? undefined : closes[placeAt(dates, day)]; return close ? (close / start - 1) * 100 : null; });
  return line.filter((value) => value !== null).length >= 2 ? line : null;
}

/** That one day's own change in percent, or null when the market was shut or the close is not in yet. */
export function changeOn(day: string, read: Closes | null): number | null {
  if (!read) return null;
  const { dates, closes } = finished(read);
  const at = dates.indexOf(day);
  return at > 0 && closes[at - 1] ? (closes[at]! / closes[at - 1]! - 1) * 100 : null;
}
