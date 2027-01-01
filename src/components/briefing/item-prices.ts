import { dayMove, type MoveDay } from '@/lib/day-move';
import { formatListingPrice } from '@/lib/format';
import { dayOfMove, moveDayWords, moveSession } from '@/lib/home-words';
import { formatMove, moveSide, type MoveSide } from '@/lib/updates/flat-band';
import type { DashboardData } from '@/types/scanner';

/** What an item's row shows of its company: the latest price as printed, and that session's move with its day. */
export type BriefingPrice = { value: string; move?: { text: string; side: MoveSide; day: MoveDay } };

/**
 * The prices of the companies an edition names, from the same read as the rest of the app. A name with no real price
 * is left out, and a move nobody can place on a day is not given: neither is ever nought.
 */
export function briefingPrices(data: Pick<DashboardData, 'signals'>, named: ReadonlySet<string>): Record<string, BriefingPrice> {
  const prices: Record<string, BriefingPrice> = {};
  for (const signal of data.signals) {
    if (!named.has(signal.symbol) || signal.sample || !Number.isFinite(signal.close) || signal.close <= 0) continue;
    const read = dayMove(signal.symbol, { signal });
    prices[signal.symbol] = {
      value: formatListingPrice(signal.close, signal.symbol),
      ...(read && moveSession(signal)
        ? {
            move: {
              text: formatMove(read.pct),
              side: moveSide(read.pct),
              // Only what names the day: the rest of the stored row is not the page's to send.
              day: { symbol: signal.symbol, priceDay: signal.priceDay, priceFinal: signal.priceFinal, lastUpdated: signal.lastUpdated },
            },
          }
        : {}),
    };
  }
  return prices;
}

/** Which day a list's moves are from, said once over it: "moves are today's", or "moves are from Friday". */
export function movesWords(prices: readonly (BriefingPrice | undefined)[], now?: Date): string | null {
  const days = prices.flatMap((price) => (price?.move ? [price.move.day] : []));
  if (days.length === 0) return null;
  const when = moveDayWords(days, now);
  if (when === 'today') return "moves are today's";
  return when.startsWith('on ') ? `moves are from ${when.slice(3)}` : "each move is from its own market's last day";
}

/** One name's move with its day, as an opened item prints it: "+1.2% today", "+1.2% on Friday". */
export const moveOnDay = ({ text, day }: NonNullable<BriefingPrice['move']>, now?: Date): string => [text, dayOfMove(day, now)].filter(Boolean).join(' ');
