import type { DailyPriceSeries } from '@/lib/live-signals';

/**
 * The price card's ranges, as mockups/ticker.html draws them under the chart (1M chosen when the page opens).
 * Each is counted in calendar days back from the newest close, the way the month of prices always was.
 */
export const PRICE_RANGES = [
  { value: '1W', label: '1W', days: 7, words: 'a week' },
  { value: '1M', label: '1M', days: 30, words: 'a month' },
  { value: '3M', label: '3M', days: 91, words: 'three months' },
  { value: '1Y', label: '1Y', days: 366, words: 'a year' },
] as const;

export type PriceRange = (typeof PRICE_RANGES)[number]['value'];

export const DEFAULT_PRICE_RANGE: PriceRange = '1M';

/** The days the live engine passes on: the longest range. */
export const PRICE_HISTORY_DAYS = PRICE_RANGES[PRICE_RANGES.length - 1].days;

/** The closes dated on or after `days` calendar days before the newest one, oldest first. */
export function pointsWithin(points: DailyPriceSeries['points'], days: number): DailyPriceSeries['points'] {
  // Upstream closes can arrive out of order. Derive the range and drawing order from dates.
  const ordered = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const newest = ordered.at(-1);
  if (!newest) return [];
  const cutoff = new Date(Date.parse(newest.date) - days * 86_400_000).toISOString().slice(0, 10);
  return ordered.filter((point) => point.date >= cutoff);
}

/**
 * How far the first close in a range may sit after the range's start before the range is called short: a week,
 * for weekends, holidays and a year's read that starts a day or two inside the year.
 */
const SPAN_SLACK_DAYS = 7;

export type RangeRead =
  /** Under two closes in the range, or closes without a currency: nothing honest to draw. */
  | { kind: 'too-few' }
  /** The closes to draw; `since` names the first close's day when the closes start later than the range does. */
  | { kind: 'line'; points: DailyPriceSeries['points']; since?: string };

const priced = (series: DailyPriceSeries) => /^[A-Z]{3}$/.test(series.currency ?? '');

/** Whether any range of this read can draw: two closes or more, with a currency. */
export function canDrawAnyRange(series: DailyPriceSeries): boolean {
  return series.points.length >= 2 && priced(series);
}

/** "14 Oct", or "14 Oct 2025" when the year is not the newest close's year. */
function dayWords(date: string, newest: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  const sameYear = date.slice(0, 4) === newest.slice(0, 4);
  return day.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

/**
 * The same day of the month, that many months earlier; the month's last day when it has no such day. The one rule for a
 * month, three months and a year: the stock page, its candles, Portfolio, Saved and the watchlist all count with it.
 */
export function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastOfMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(date, lastOfMonth));
  return first.toISOString().slice(0, 10);
}

const MONTHS_IN: Partial<Record<PriceRange, number>> = { '1M': 1, '3M': 3, '1Y': 12 };

/** The day a range is measured from: the same day of an earlier month, as "How it is doing" has it. A week is seven days. */
export function rangeStart(newest: string, range: PriceRange): string {
  const months = MONTHS_IN[range];
  return months ? monthsBefore(newest, months) : new Date(Date.parse(newest) - 7 * 86_400_000).toISOString().slice(0, 10);
}

/**
 * One range as "How it is doing" measures it, for a chart that prints the change beside it: from the close on the
 * range's first day, or the last one before it. Closes that start later are drawn from their first. A week is not measured
 * from a close more than a week before it: after a gap in the closes that line would be of several weeks.
 */
export function measuredRange(series: DailyPriceSeries, range: PriceRange): RangeRead {
  if (!canDrawAnyRange(series)) return { kind: 'too-few' };
  const ordered = [...series.points].sort((a, b) => a.date.localeCompare(b.date));
  const newest = ordered.at(-1)!.date;
  const start = rangeStart(newest, range);
  const from = Math.max(0, ordered.filter((point) => point.date <= start).length - 1);
  const stale = range === '1W' && Date.parse(start) - Date.parse(ordered[from]!.date) > SPAN_SLACK_DAYS * 86_400_000;
  const points = ordered.slice(stale ? from + 1 : from);
  if (points.length < 2) return { kind: 'too-few' };
  const late = Date.parse(points[0]!.date) - Date.parse(start) > SPAN_SLACK_DAYS * 86_400_000;
  return late ? { kind: 'line', points, since: dayWords(points[0]!.date, newest) } : { kind: 'line', points };
}

/**
 * The closes a one-year read is missing: from the one its year is measured from, up to the first it holds. They come from
 * a longer read of the same stock, oldest first. None when it holds them already, when the longer read does not reach
 * back that far, or when the two differ on the day they share, as they do just after a share split.
 */
export function closesMissing(given: DailyPriceSeries['points'], longer: DailyPriceSeries['points']): DailyPriceSeries['points'] {
  const first = given[0];
  const newest = given.at(-1);
  if (!first || !newest) return [];
  const start = rangeStart(newest.date, '1Y');
  const shared = longer.find((point) => point.date === first.date);
  if (first.date <= start || !shared || Math.abs(shared.value / first.value - 1) > 0.005) return [];
  const older = longer.filter((point) => point.date < first.date);
  const from = older.filter((point) => point.date <= start).length - 1;
  return from < 0 ? [] : older.slice(from).filter((point) => point.value > 0);
}

/** What the price card can draw for one range of a read. */
export function rangeRead(series: DailyPriceSeries, days: number): RangeRead {
  if (!canDrawAnyRange(series)) return { kind: 'too-few' };
  const points = pointsWithin(series.points, days);
  const first = points[0];
  const newest = points.at(-1);
  if (!first || !newest || points.length < 2) return { kind: 'too-few' };
  const start = Date.parse(newest.date) - days * 86_400_000;
  const late = Date.parse(first.date) - start > SPAN_SLACK_DAYS * 86_400_000;
  return late ? { kind: 'line', points, since: dayWords(first.date, newest.date) } : { kind: 'line', points };
}

