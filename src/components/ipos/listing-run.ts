import { finishedCloses } from '@/components/radar/finished-closes';
import type { DailyPriceSeries } from '@/lib/live-signals';

/**
 * What a company has done since it listed, from its daily closes alone (explore-ipos-v3.html). It starts at the first
 * day's close, which is a price Lyra reads itself: the calendar's offer price is printed as the calendar gives it, and
 * nothing is worked out from it.
 */
export type ListingRun = {
  currency: DailyPriceSeries['currency'];
  /** Its finished closes, the first day's first. */
  points: DailyPriceSeries['points'];
  /** The change since that first close, in percent. Null on the first day. */
  move: number | null;
};

/** A line of fewer closes than this is a stroke, not a picture, so the page counts them in words instead. */
export const LEAST_CLOSES = 5;

const DAY_MS = 86_400_000;
/** A listing can slip a few days past the calendar's day, or come just before it. */
const EARLY_DAYS = 5;
const LATE_DAYS = 7;

/**
 * The run of one listing, or null when these closes are not its own. A company that listed in November has no closes
 * from June: where there are some, the ticker was another company's before, or this one traded elsewhere first, and its
 * change "since listing" would be about the wrong thing.
 */
export function listingRun(symbol: string, listedOn: string, read: { dates: string[]; closes: number[]; lastDayFinished?: boolean }): ListingRun | null {
  const { currency, points } = finishedCloses(symbol, read);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  const after = (Date.parse(first.date) - Date.parse(listedOn)) / DAY_MS;
  if (!(after >= -EARLY_DAYS && after <= LATE_DAYS)) return null;
  return { currency, points, move: points.length > 1 ? (last.value / first.value - 1) * 100 : null };
}

/** "1 close", "3 closes". */
export const closesSoFar = (count: number) => `${count} ${count === 1 ? 'close' : 'closes'} so far`;
