import { priceWords } from '@/components/tickers/candles';
import { currencySign, formatSessionDay } from '@/lib/format';
import { tradingCurrency } from '@/lib/fx';
import type { ScoreRead } from '@/lib/live-signals';
import { exchangeOf, isTradingDayOn } from '@/lib/market-calendar';
import { PRICE_RANGES } from '@/lib/price-range';
import type { BandEdges } from '@/lib/score-bands';

/**
 * "The score over time" on a stock's page (mockups/company-page-dots-v3.html, frames 5, 6, 11 and 12). Pure.
 *
 * - One month or three: the score needs months of closes before its first day, so no longer span is honest.
 * - A day the market traded and the source has no close for has no score. It stays in the table, and the day after it
 *   has no change, because that would span two days.
 * - It is today's rules over past closes, and says so. It never says what a score will do, or why it moved.
 */
export interface ScoreRow {
  day: string;
  /** "Fri 11 Dec". */
  name: string;
  /** Null on a day with no close. */
  score: number | null;
  change: number | null;
  close: string | null;
}

export interface ScoreSpan {
  range: '1M' | '3M';
  label: string;
  value: string;
  /** "Up 16, from 52 on 30 Sep". */
  note: string;
  /** The place of its first day in `rows`; it runs to the last one. */
  from: number;
  /** Scores for the gridlines, top first, the two bands among them. */
  marks: number[];
  heard: string;
}

export interface ScoreOverTimeRead {
  /** Oldest first, longer than any span at the front, so the first days of one still have the days before them. */
  rows: ScoreRow[];
  spans: ScoreSpan[];
  /** Over the closes in the table: "US$". */
  unit: string;
  /** The last finished close. */
  through: string;
}

/** The longest span and a week over, so its first days have rows before them in the table. */
export const SCORE_DAYS = 98;
const EACH_SIDE = 2;

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const shortDay = (day: string) => formatSessionDay(day).replace(/^\S+ /, '');

/** Gridlines that hold every score and both bands: the bands themselves, and a round ten above and below. */
function marksFor(scores: number[], { alert, watchlist }: BandEdges): number[] {
  const top = Math.min(100, Math.ceil((Math.max(...scores, alert) + 5) / 10) * 10);
  const bottom = Math.max(0, Math.floor((Math.min(...scores, watchlist) - 5) / 10) * 10);
  return [...new Set([top, alert, watchlist, bottom])].sort((a, b) => b - a);
}

/** Null when there are too few closes for a line. */
export function scoreOverTime(read: ScoreRead, symbol: string, edges: BandEdges): ScoreOverTimeRead | null {
  const scored = read.days;
  const last = scored[scored.length - 1];
  if (!last || scored.length < 2) return null;
  // Lyra has the trading calendar of the US and Australia only, so elsewhere no close is called missing.
  const known = tradingCurrency(symbol) !== null;
  const exchange = exchangeOf(symbol);
  const rows: ScoreRow[] = [];
  scored.forEach(({ day, score, close }, at) => {
    const before = scored[at - 1];
    if (before && known) {
      for (let missing = nextDay(before.day); missing < day; missing = nextDay(missing)) {
        if (isTradingDayOn(missing, exchange)) rows.push({ day: missing, name: formatSessionDay(missing), score: null, change: null, close: null });
      }
    }
    const previous = rows[rows.length - 1];
    rows.push({ day, name: formatSessionDay(day), score, change: previous?.score == null ? null : score - previous.score, close: priceWords(close, 'unknown') });
  });

  const spans = (['1M', '3M'] as const).flatMap((range): ScoreSpan[] => {
    const { days } = PRICE_RANGES.find(({ value }) => value === range)!;
    const start = Date.parse(last.day) - days * 86_400_000;
    const inside = scored.filter(({ day }) => Date.parse(day) >= start);
    const first = inside[0];
    if (!first || inside.length < 2) return [];
    const moved = last.score - first.score;
    // A week's grace for weekends and holidays; past it the span is named by the day it really starts.
    const late = Date.parse(first.day) - start > 7 * 86_400_000;
    return [{
      range,
      label: late ? `Since ${shortDay(first.day)}` : range === '1M' ? 'One month' : 'Three months',
      value: `${last.score} of 100`,
      note: moved === 0 ? `The same as on ${shortDay(first.day)}` : `${moved > 0 ? 'Up' : 'Down'} ${Math.abs(moved)}, from ${first.score} on ${shortDay(first.day)}`,
      from: rows.findIndex(({ day }) => day === first.day),
      marks: marksFor(inside.map(({ score }) => score), edges),
      heard: `${symbol} score at each close, from ${first.score} on ${shortDay(first.day)} to ${last.score} on ${shortDay(last.day)}, out of 100`,
    }];
  });
  if (spans.length === 0) return null;
  return { rows, spans, unit: read.currency && /^[A-Z]{3}$/.test(read.currency) ? currencySign(read.currency) : 'Close', through: last.day };
}

export const signedScore = (change: number) => (change > 0 ? `+${change}` : String(change));

/** "Fri 11 Dec: 77, up 11". */
export function dayTitle({ name, score, change }: ScoreRow): string {
  if (score === null) return `${name}: no close`;
  return `${name}: ${score}${change === null ? '' : change === 0 ? ', no change' : `, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}`}`;
}

/** The pressed day with two trading days either side. */
export const daysBeside = (rows: readonly ScoreRow[], at: number) => rows.slice(Math.max(0, at - EACH_SIDE), at + EACH_SIDE + 1);
