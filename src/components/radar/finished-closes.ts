import type { DailyPriceSeries } from '@/lib/live-signals';
import { adjacentSessions, isTradingDayOn } from '@/lib/market-calendar';
import { tradeCurrency } from '@/lib/symbols';

/** These public close series use the listing suffix for currency. Unknown listings have no calendar here. */
export function comparableCloses(previous: string | undefined, day: string, currency: string): boolean {
  if (!previous || (currency !== 'USD' && currency !== 'AUD')) return false;
  const market = currency === 'AUD' ? 'ASX' : 'US';
  // Two finished closes exactly one day apart cannot hide a missing session, even in an
  // old series predating the holiday list. Spanning a gap needs the dated market calendar.
  if (Date.parse(day) - Date.parse(previous) === 86_400_000) {
    return isTradingDayOn(previous, market) && isTradingDayOn(day, market);
  }
  return adjacentSessions(previous, day, market);
}

/** Two consecutive data points may be several trading sessions apart. */
export function previousSessionClose({ currency, points }: DailyPriceSeries) {
  const last = points.at(-1);
  const before = points.at(-2);
  return last && before && comparableCloses(before.date, last.date, currency) ? before : undefined;
}

/** The finished daily closes of one name as points, oldest first. A day still trading is not a close. */
export function finishedCloses(symbol: string, read: { dates: string[]; closes: number[]; lastDayFinished?: boolean }): DailyPriceSeries {
  const days = read.lastDayFinished === false ? read.closes.length - 1 : read.closes.length;
  const points = read.dates
    .slice(0, days)
    .map((date, at) => ({ date, value: read.closes[at]! }))
    .filter((point) => Number.isFinite(point.value) && point.value > 0);
  return { currency: tradeCurrency(symbol), points };
}
