import { listingDay, priceStampOf, type PriceStamp } from '@/lib/price-as-of';
import type { LateName, WatchlistRow } from '@/types/scanner';

/** What is kept of a name with no new price: the day of its last one and, where Lyra still has it, that price. */
export interface Behind {
  day: string | null;
  price: number | null;
  stamp: PriceStamp;
}

/** A row of a name with no new price. `behind` is left out when the row's own price is newer than the scan's: then only the score is old. */
export interface LateMarks {
  noScore?: true;
  behind?: Behind;
}

/**
 * The list's rows with every figure worked out from an old price taken off a name that has no new one
 * (mockups/partial-on-pages-v3.html, 5). It has no move, no score and no gap to its level, so it is never near, strong or
 * triggered, and it goes after the names that can be measured. The reader's own rule and note stay.
 *
 * A name with no scan for over five days has its price asked for on its own, and that one can be today's. It keeps that
 * price with its move and its gap, and leaves out only the score.
 */
export function withLateRows<T extends WatchlistRow>(rows: readonly T[], late: readonly LateName[] | undefined): Array<T & LateMarks> {
  if (!late?.length) return [...rows];
  const dayOf = new Map(late.map((name) => [name.symbol, name.priceDay]));
  return rows.map((row) => {
    const symbol = row.symbol.toUpperCase();
    if (!dayOf.has(symbol)) return row;
    const day = dayOf.get(symbol) ?? null;
    const stamp = priceStampOf(row);
    const pricedOn = stamp.priceDay ?? stamp.sessionDate ?? listingDay(row.symbol, stamp.stamp);
    const priced = Number.isFinite(row.currentPrice);
    const noScore = {
      ...row,
      noScore: true as const,
      signalScore: null,
      scoreDelta: null,
      alertScanScore: undefined,
      rsi: Number.NaN,
      macdHistogram: Number.NaN,
      volumeRatio: Number.NaN,
    };
    // A rule on the score alone was last met by the old score.
    if (priced && pricedOn && (day === null || pricedOn > day)) return row.targetBuyZone === null ? { ...noScore, triggerState: 'not_ready' as const } : noScore;
    return {
      ...noScore,
      behind: { day, price: priced ? row.currentPrice : null, stamp },
      currentPrice: Number.NaN,
      dayChangePct: null,
      distanceToTarget: Number.NaN,
      triggerState: 'not_ready' as const,
    };
  });
}

/** "WOLF has no new price.", for the line under the list. */
export function noNewPriceWords(symbols: readonly string[]): string | null {
  if (symbols.length === 0) return null;
  if (symbols.length > 2) return `${symbols.length} names have no new price.`;
  return `${symbols.join(' and ')} ${symbols.length === 1 ? 'has' : 'have'} no new price.`;
}
