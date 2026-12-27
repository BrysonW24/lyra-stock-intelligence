import type { DailyPriceSeries } from '@/lib/live-signals';
import { tradeCurrency } from '@/lib/symbols';

/** The finished daily closes of one name as points, oldest first. A day still trading is not a close. */
export function finishedCloses(symbol: string, read: { dates: string[]; closes: number[]; lastDayFinished?: boolean }): DailyPriceSeries {
  const days = read.lastDayFinished === false ? read.closes.length - 1 : read.closes.length;
  const points = read.dates
    .slice(0, days)
    .map((date, at) => ({ date, value: read.closes[at]! }))
    .filter((point) => Number.isFinite(point.value) && point.value > 0);
  return { currency: tradeCurrency(symbol), points };
}
