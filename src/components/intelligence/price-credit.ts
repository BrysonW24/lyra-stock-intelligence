import { dayMove } from '@/lib/day-move';
import { moveSession } from '@/lib/home-words';
import { markPrice, markSourceWords, sessionsBehind } from '@/lib/mark-price';
import type { TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';

/** The row prints its move with its day ("+1.8% Thu"), so its price is dated where it stands. */
function saysItsDay(signal: SignalRow): boolean {
  const move = dayMove(signal.symbol, { signal });
  return move !== null && moveSession(move.day) !== null;
}

/**
 * Whose the prices of these names are, for the last line of the page. It stands without a day only while every one of
 * them says its own day in its row; otherwise it names the close they are from. Null when none has a price, and for
 * examples, whose prices are made up. Worked out on the server, so the page is sent only the words.
 */
export function priceCredit(signals: readonly SignalRow[], mode: TickerPageMode, wanted: ReadonlySet<string>, now?: Date): string | null {
  const priced = mode === 'demo' ? [] : signals.filter((signal) => wanted.has(signal.symbol) && markPrice(signal) > 0);
  if (priced.length === 0) return null;
  return priced.every(saysItsDay) ? 'Prices: Yahoo Finance' : markSourceWords(sessionsBehind(priced, now), now);
}
