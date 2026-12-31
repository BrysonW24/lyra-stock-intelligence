import { priceStampOf, type PriceStamp } from '@/lib/price-as-of';
import type { LateName, WatchlistRow } from '@/types/scanner';

/** What is kept of a name with no new price: the day of its last one and, where Lyra still has it, that price. */
export interface Behind {
  day: string | null;
  price: number | null;
  stamp: PriceStamp;
}

/**
 * The list's rows with every figure worked out from an old price taken off a name that has no new one
 * (mockups/partial-on-pages-v3.html, 5). It has no move, no score and no gap to its level, so it is never near, strong or
 * triggered, and it goes after the names that can be measured. The reader's own rule and note stay.
 */
export function withLateRows<T extends WatchlistRow>(rows: readonly T[], late: readonly LateName[] | undefined): Array<T & { behind?: Behind }> {
  if (!late?.length) return [...rows];
  const dayOf = new Map(late.map((name) => [name.symbol, name.priceDay]));
  return rows.map((row) => {
    const symbol = row.symbol.toUpperCase();
    if (!dayOf.has(symbol)) return row;
    return {
      ...row,
      behind: { day: dayOf.get(symbol) ?? null, price: Number.isFinite(row.currentPrice) ? row.currentPrice : null, stamp: priceStampOf(row) },
      currentPrice: Number.NaN,
      dayChangePct: null,
      distanceToTarget: Number.NaN,
      signalScore: null,
      scoreDelta: null,
      alertScanScore: undefined,
      triggerState: 'not_ready' as const,
      rsi: Number.NaN,
      macdHistogram: Number.NaN,
      volumeRatio: Number.NaN,
    };
  });
}

/** "WOLF has no new price.", for the line under the list. */
export function noNewPriceWords(symbols: readonly string[]): string | null {
  if (symbols.length === 0) return null;
  if (symbols.length > 2) return `${symbols.length} names have no new price.`;
  return `${symbols.join(' and ')} ${symbols.length === 1 ? 'has' : 'have'} no new price.`;
}
