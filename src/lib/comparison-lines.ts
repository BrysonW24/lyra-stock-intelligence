/**
 * The chosen names of Comparison Lab as lines on one chart: each name's daily closes over the period as a percent
 * from the same day, so the one further up did better. Figures only: the screen draws them, and nothing here says
 * what to do. Each change is in the share's own currency, so no exchange rate moves a line.
 */
import { dayBefore, indexLine, type ClosesBySymbol } from '@/lib/portfolio-lines';

export const COMPARE_SPANS = ['1M', '3M', '1Y'] as const;
export type CompareSpan = (typeof COMPARE_SPANS)[number];
const MONTHS: Record<CompareSpan, number> = { '1M': 1, '3M': 3, '1Y': 12 };
/** A period in a sentence and at the head of a table row. */
export const SPAN_WORDS: Record<CompareSpan, string> = { '1M': '1 month', '3M': '3 months', '1Y': '1 year' };

/** Two exchanges can open a day apart, and a year's read can start a session after the day asked for. Past this a line started late. */
const LATE_DAYS = 7;
const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export interface CompareLine {
  symbol: string;
  /** One for each of `days`: the change from the line's first close, in percent. Null before the line starts. */
  points: Array<number | null>;
  /** The change on the last day. */
  changePct: number;
  /** The day the line starts on. */
  from: string;
  /** The record is too short for the period, so the line starts part-way through it. The screen says so. */
  late: boolean;
}

export interface CompareLines {
  /** The days the chart draws, oldest first. */
  days: string[];
  lines: CompareLine[];
}

/**
 * The lines of the chosen names over a period. The period ends on the newest close read for any of them and is
 * measured from the last close on or before its first day, so the first session inside it is in the figure. A name
 * with no closes has no line. Null when fewer than two days can be drawn.
 */
export function compareLines(symbols: string[], closes: ClosesBySymbol | null, span: CompareSpan): CompareLines | null {
  const read = symbols.flatMap((symbol) => {
    const series = closes?.[symbol];
    return series && series.closes.length > 1 && series.dates.length === series.closes.length ? [{ symbol, series }] : [];
  });
  const end = read.map(({ series }) => series.dates[series.dates.length - 1]!).sort().pop();
  if (!end) return null;
  const start = dayBefore(end, { months: MONTHS[span] });
  const inside = new Set<string>();
  let first: string | null = null;
  for (const { series } of read) {
    for (const day of series.dates) {
      if (day > end) break;
      if (day > start) inside.add(day);
      else if (first === null || day > first) first = day;
    }
  }
  if (first !== null) inside.add(first);
  const days = [...inside].sort();
  if (days.length < 2) return null;
  const lines = read.flatMap(({ symbol, series }) => {
    const line = indexLine(series, days);
    return line ? [{ symbol, points: line.points, changePct: line.changePct, from: line.from, late: daysBetween(days[0]!, line.from) > LATE_DAYS }] : [];
  });
  return lines.length > 0 ? { days, lines } : null;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayAndMonth = (day: string) => `${Number(day.slice(8, 10))} ${MONTH[Number(day.slice(5, 7)) - 1]}`;

/** The days named along the foot: the first, the middle and the last, as "24 Sep", "8 Nov", "23 Dec". A line into another year says the year on its first day. */
export function compareFootDays(days: string[]): string[] {
  if (days.length < 2) return [];
  const [first, last] = [days[0]!, days[days.length - 1]!];
  const start = first.slice(0, 4) === last.slice(0, 4) ? dayAndMonth(first) : `${dayAndMonth(first)} ${first.slice(0, 4)}`;
  if (days.length < 10) return [start, dayAndMonth(last)];
  return [start, dayAndMonth(days[Math.round((days.length - 1) / 2)]!), dayAndMonth(last)];
}
