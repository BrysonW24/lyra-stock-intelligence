/**
 * What the news did to its names: each name's price and move, and how many of a story's names rose and fell. Worked out
 * on the server from the scan's own rows, so nothing is asked for here and a story's bar never disagrees with the rows
 * it opens on.
 */
import { moveReadingDay, rowMove } from '@/components/radar/words';
import { dayMove } from '@/lib/day-move';
import { figuresShown, priceText, type TickerPageMode } from '@/lib/ticker-screen';
import { moveSide } from '@/lib/updates/flat-band';
import type { SignalRow } from '@/types/scanner';

/** A name's price and its move that day, both as printed. */
export type NamePrice = { value: string; sub?: string; tone: 'up' | 'down' | 'flat' };

/** How a story's names moved. `unread` have no move Lyra could read. `day` is "today", "on Friday", or "last session" over different days. */
export type StoryMoves = { up: number; down: number; flat: number; unread: number; day: string };

/** One name's move in percent, or null when it was not read. An example's move is made up and belongs to no day, so it is taken as it is. */
function movePct(signal: SignalRow): number | null {
  const pct = signal.sample ? signal.priceChange1d : dayMove(signal.symbol, { signal })?.pct;
  return pct !== undefined && Number.isFinite(pct) ? pct : null;
}

/** The price and the day's move of each wanted name the scan holds, as Today's scan prints them. A name it does not hold has none. */
export function namePrices(signals: readonly SignalRow[], mode: TickerPageMode, wanted: ReadonlySet<string>): Record<string, NamePrice> {
  const prices: Record<string, NamePrice> = {};
  for (const signal of signals) {
    if (!wanted.has(signal.symbol) || !figuresShown(signal, mode) || !Number.isFinite(signal.close) || signal.close <= 0) continue;
    const pct = movePct(signal);
    const move = rowMove(signal, mode);
    prices[signal.symbol] = { value: priceText(signal, mode), sub: move?.text, tone: pct === null || move?.tone === 'flat' ? 'flat' : moveSide(pct) };
  }
  return prices;
}

/** Null when no name's move was read: there is nothing to draw, and a missing move is never a flat one. */
export function storyMoves(tickers: readonly string[], bySymbol: ReadonlyMap<string, SignalRow>, mode: TickerPageMode, now?: Date): StoryMoves | null {
  const counts = { up: 0, down: 0, flat: 0 };
  const real: Array<{ day: string; when: string }> = [];
  for (const symbol of tickers) {
    const signal = bySymbol.get(symbol);
    if (!signal || !figuresShown(signal, mode) || !Number.isFinite(signal.close) || signal.close <= 0) continue;
    const pct = movePct(signal);
    if (pct === null) continue;
    if (!signal.sample) {
      const reading = moveReadingDay(signal, now);
      if (!reading) continue;
      real.push(reading);
    }
    counts[moveSide(pct)] += 1;
  }
  const read = counts.up + counts.down + counts.flat;
  if (read === 0) return null;
  const first = real[0];
  const day = !first ? '' : real.every((r) => r.day === first.day && r.when === first.when) ? first.when : 'last session';
  return { ...counts, unread: tickers.length - read, day };
}

/** "11 of 15 down": where most of them are, out of the names whose move was read. "3 up, 3 down" when those two are even. */
export function mostMoved({ up, down, flat }: StoryMoves): string {
  const read = up + down + flat;
  if (flat > Math.max(up, down)) return `${flat} of ${read} flat`;
  if (up === down) return `${up} up, ${down} down`;
  return up > down ? `${up} of ${read} up` : `${down} of ${read} down`;
}

/** "4 up today", "11 down": each count that is not nought, with the day said once, on the first. */
export function moveCounts({ up, down, flat, unread, day }: StoryMoves): string[] {
  const said = [[up, 'up'], [down, 'down'], [flat, 'flat']] as const;
  const counts = said.filter(([count]) => count > 0).map(([count, side], at) => `${count} ${side}${at === 0 && day ? ` ${day}` : ''}`);
  return unread > 0 ? [...counts, `${unread} not read`] : counts;
}
