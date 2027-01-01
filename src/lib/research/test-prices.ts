/**
 * The one place that knows how the forward test's prices are stored (price_closes, share_events and price_read_to).
 * Closes are kept as they traded, so a split is worked in here and nowhere else.
 */
import type { Exchange } from '@/lib/market-calendar';
import { tickerOn, type Prices } from './forward-test';

export interface CloseRow {
  symbol: string;
  day: string;
  /** Null when nobody traded that day or the source had nothing. */
  close: number | null;
}

export interface ShareEventRow {
  symbol: string;
  day: string;
  kind: 'split' | 'dividend';
  /** For a split, the new shares each old one became. */
  value: number;
}

export interface ReadToRow {
  exchange: Exchange;
  /** The last day the exchange's closes are complete to. */
  day: string;
}

export interface StoredPrices {
  closes: readonly CloseRow[];
  events: readonly ShareEventRow[];
  readTo: readonly ReadToRow[];
  /** From contracts/ended-listings.json. Null when not known, which is never the same as nought. */
  finalValue: Prices['finalValue'];
}

/** Dividends are left out on both sides: the rule compares prices. */
export function pricesFrom({ closes, events, readTo, finalValue }: StoredPrices): Prices {
  const closeAt = new Map(closes.map((row) => [`${row.symbol} ${row.day}`, row.close]));
  const splits = events.filter((event) => event.kind === 'split');
  const splitsOf = new Map<string, ShareEventRow[]>();
  /** The company's own splits: under the ticker it had on the day, and never those of the next owner of its letters. */
  const ownSplits = (symbol: string): ShareEventRow[] => {
    const held = splitsOf.get(symbol) ?? splits.filter((split) => tickerOn(symbol, split.day) === split.symbol);
    splitsOf.set(symbol, held);
    return held;
  };
  const dayOf = (exchange: Exchange) => readTo.find((row) => row.exchange === exchange)?.day ?? '';
  return {
    closeOn: (symbol, day) => {
      const close = closeAt.get(`${symbol} ${day}`) ?? null;
      // A close on the day of a split is already in the new shares.
      return close === null ? null : ownSplits(symbol).reduce((price, split) => (split.day > day ? price / split.value : price), close);
    },
    finalValue,
    // One saved day holds companies from both exchanges, so both must be complete. With either unread, nothing is finished.
    readTo: dayOf('US') < dayOf('ASX') ? dayOf('US') : dayOf('ASX'),
  };
}
