import { comparableCloses } from '@/components/radar/finished-closes';
import type { DailyPriceSeries } from '@/lib/live-signals';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { rangeRead } from '@/lib/price-range';
import { moveSide } from '@/lib/updates/flat-band';

/**
 * How the small companies did on their newest finished day, for the first card of Small companies
 * (explore-small-caps-v3.html). Daily closes in, figures out: nothing is read here.
 */

/** Each name's finished daily closes, by ticker. A name with none is not in it. */
export type ClosesByName = Record<string, DailyPriceSeries>;

export type SmallCapsDay = {
  /** The day most of the names last closed on, "2026-12-24". */
  day: string;
  /** Each name's move on that day, in percent. A name with no close that day, or none before it, is not in it. */
  moves: Record<string, number>;
  /** The middle move of those. */
  typical: number;
  up: number;
  down: number;
  flat: number;
};

/** A theme needs this many names with closes before its line is drawn: under it, one company is most of the line. */
export const LEAST_FOR_A_LINE = 5;

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The middle of a list: the mean of the middle two where there is no single one. */
function middle(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

/** The move into `day` from the close before it, in percent. Null without both closes. */
function moveOn(dates: string[], closes: number[], day: string, currency: string): number | null {
  const at = dates.lastIndexOf(day);
  if (!comparableCloses(dates[at - 1], day, currency)) return null;
  const [was, now] = [closes[at - 1], closes[at]];
  return was > 0 && now > 0 && Number.isFinite(was) && Number.isFinite(now) ? (now / was - 1) * 100 : null;
}

/** How the names did on the day most of them last closed on. Null when none has two closes. */
export function smallCapsDay(closes: ClosesByName): SmallCapsDay | null {
  const lastDays = new Map<string, number>();
  for (const { points } of Object.values(closes)) {
    const last = points.length > 1 ? points.at(-1)!.date : undefined;
    if (last) lastDays.set(last, (lastDays.get(last) ?? 0) + 1);
  }
  const day = [...lastDays].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0];
  if (!day) return null;
  const moves: Record<string, number> = {};
  for (const [symbol, { points, currency }] of Object.entries(closes)) {
    const move = moveOn(points.map((point) => point.date), points.map((point) => point.value), day, currency);
    if (move !== null) moves[symbol] = move;
  }
  const all = Object.values(moves);
  if (!all.length) return null;
  const count = (side: ReturnType<typeof moveSide>) => all.filter((move) => moveSide(move) === side).length;
  return { day, moves, typical: middle(all), up: count('up'), down: count('down'), flat: count('flat') };
}

/** The index's own move on the same day, or null when it has no close for it. */
export const indexMove = (index: IndexSeries | null, day: string): number | null => (index ? moveOn(index.dates, index.closes, day, 'USD') : null);

/** The plain average move of some names on the day, how many of them it covers and how many rose. Null when it covers none. */
export function averageMove(symbols: string[], { moves }: SmallCapsDay): { move: number; read: number; up: number } | null {
  const read = symbols.flatMap((symbol) => (moves[symbol] === undefined ? [] : [moves[symbol]]));
  return read.length ? { move: mean(read), read: read.length, up: read.filter((move) => moveSide(move) === 'up').length } : null;
}

export type AverageLine = {
  dates: string[];
  /** The plain average change of the names since the first date, in percent. */
  own: number[];
  /** The index over the same dates. Null when it has no close at either end. */
  index: Array<number | null> | null;
  /** How many names the average is of. */
  names: number;
};

/** The names with closes over the whole range up to `day`, each as its closes by date. A younger listing is not in it. */
export function overTheRange(symbols: string[], closes: ClosesByName, day: string, days: number): Map<string, Map<string, number>> {
  return new Map(
    symbols.flatMap((symbol) => {
      const series = closes[symbol];
      if (!series) return [];
      const read = rangeRead({ ...series, points: series.points.filter((point) => point.date <= day) }, days);
      return read.kind === 'line' && !read.since ? [[symbol, new Map(read.points.map((point) => [point.date, point.value]))] as const] : [];
    }),
  );
}

/**
 * Some names as one line against the index: the plain average of each one's change since the first day. Only names with
 * closes over the whole range are in it, and only the days all of them closed on, so no day is an average of fewer.
 * Null with fewer than `least` such names.
 */
export function averageLine(symbols: string[], closes: ClosesByName, index: IndexSeries | null, day: string, days: number, least = LEAST_FOR_A_LINE): AverageLine | null {
  const lines = [...overTheRange(symbols, closes, day, days).values()];
  if (lines.length < Math.max(1, least)) return null;
  const dates = [...lines[0]!.keys()].filter((date) => lines.every((line) => line.has(date)));
  const [first, last] = [dates[0], dates.at(-1)];
  if (!first || !last || dates.length < 2) return null;
  const theirs = new Map((index?.dates ?? []).map((date, at) => [date, index!.closes[at]!]));
  const start = theirs.get(first);
  return {
    dates,
    own: dates.map((date) => mean(lines.map((line) => (line.get(date)! / line.get(first)! - 1) * 100))),
    index: start && theirs.has(last) ? dates.map((date) => (theirs.has(date) ? (theirs.get(date)! / start - 1) * 100 : null)) : null,
    names: lines.length,
  };
}
