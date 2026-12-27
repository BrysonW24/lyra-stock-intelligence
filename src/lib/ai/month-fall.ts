/**
 * The holding that fell most over the last 30 days, set beside its own market's index over the same days (ask-v3.html,
 * frame 5: "BHP.AX is down 8% this month. The ASX 200 rose 1%."). Pure, and safe in the browser: it is given public
 * closes by ticker, never a share count or a price paid.
 */
import type { IndexSeries } from '@/lib/portfolio-frame';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import { listingOf } from '@/lib/price-as-of';
import { pointsWithin } from '@/lib/price-range';

const DAYS = 30;
/** The least the closes may span and still be called 30 days: a month, less a week for weekends and holidays. */
const LEAST_MS = 23 * 86_400_000;

type Indices = { USD: IndexSeries | null; AUD: IndexSeries | null };

export interface MonthFall {
  /** "BHP.AX is down 8% over 30 days", or what is true when none fell or the closes could not be read. */
  line: string;
  /** "The ASX 200 rose 1%". Left out when its closes do not cover the same days. */
  index?: string;
  /** The name to open. Left out when no name is said. */
  symbol?: string;
}

/** The index's close on that day itself: two different days are never set against each other. */
function closeOn(series: IndexSeries, day: string): number | null {
  const value = series.closes[series.dates.indexOf(day)];
  return typeof value === 'number' && value > 0 ? value : null;
}

function indexOver(symbol: string, from: string, to: string, indices: Indices | null | undefined): string | undefined {
  const market = listingOf(symbol).sessions;
  const asx = market === 'ASX';
  const series = asx ? indices?.AUD : market === 'US' ? indices?.USD : null;
  const name = asx ? 'ASX 200' : 'S&P 500';
  if (!series) return undefined;
  const [first, last] = [closeOn(series, from), closeOn(series, to)];
  if (first === null || last === null) return undefined;
  const pct = Math.round((last / first - 1) * 100);
  return pct === 0 ? `The ${name} was flat` : `The ${name} ${pct > 0 ? 'rose' : 'fell'} ${Math.abs(pct)}%`;
}

/** What the last 30 days say of the names held. `closes` null is a read that failed. */
export function monthFall(names: readonly string[], closes: ClosesBySymbol | null, indices: Indices | null | undefined): MonthFall {
  const moves = names.flatMap((symbol) => {
    const series = closes?.[symbol];
    // Finished days only: the index's own line ends at its last close.
    const dates = series?.lastDayFinished === false ? series.dates.slice(0, -1) : series?.dates ?? [];
    const points = pointsWithin(dates.map((date, place) => ({ date, value: series!.closes[place]! })).filter(({ value }) => Number.isFinite(value) && value > 0), DAYS);
    const [first, last] = [points[0], points.at(-1)];
    if (!first || !last || Date.parse(last.date) - Date.parse(first.date) < LEAST_MS) return [];
    return [{ symbol, pct: Math.round((last.value / first.value - 1) * 100), exact: last.value / first.value, from: first.date, to: last.date }];
  });
  if (!moves.length) return { line: '30 days of prices did not load' };
  const worst = moves.reduce((low, move) => (move.exact < low.exact ? move : low));
  if (worst.pct >= 0) {
    if (moves.length < names.length) return { line: 'None that could be read is down over 30 days' };
    return { line: names.length === 1 ? `${worst.symbol} is not down over 30 days` : 'None of them is down over 30 days' };
  }
  const index = indexOver(worst.symbol, worst.from, worst.to, indices);
  return { line: `${worst.symbol} is down ${Math.abs(worst.pct)}% over 30 days`, symbol: worst.symbol, ...(index ? { index } : {}) };
}
