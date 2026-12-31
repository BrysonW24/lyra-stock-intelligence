import { formatSharePrice } from '@/lib/format';
import { tradeCurrency } from '@/lib/symbols';
import { DEFAULT_TARGET_SIGNAL_SCORE } from '@/lib/watchlist-rule';
import type { WatchlistRow } from '@/types/scanner';
import { isKnown, NO_SCORE_YET } from '@/lib/score-words';

/** Whose number the rule's score is. A saved rule does not say if its 60 was typed, and 60 is what Lyra fills in, so it is never called the reader's. */
const target = (score: number) => (score === DEFAULT_TARGET_SIGNAL_SCORE ? `Lyra's usual ${score}` : `your ${score}`);

/** Said after a rule in words, when its score is the one Lyra fills in. */
export const usualScoreNote = (score: number): string => (score === DEFAULT_TARGET_SIGNAL_SCORE ? ` The ${score} is Lyra's usual, unless you change it.` : '');

/**
 * The user's own rule, stated first: the price against their level, then the score against their
 * target. The engine's confirmation notes (volume, momentum) are context after this, never the lead -
 * a name that is above the buy price is not "not ready because volume is weak".
 */
export function watchRuleReason(item: WatchlistRow, /** The list does not score it, and its own page does. */ onPage = false): string | null {
  if (item.levelUnchecked) return null;
  const currency = tradeCurrency(item.symbol);
  const parts: string[] = [];
  if (item.targetBuyZone !== null && item.currentPrice > 0) {
    const gap = item.currentPrice - item.targetBuyZone;
    parts.push(
      gap > 0
        ? `Price ${formatSharePrice(item.currentPrice, currency)} is ${formatSharePrice(gap, currency)} above your ${formatSharePrice(item.targetBuyZone, currency)}.`
        : `Price ${formatSharePrice(item.currentPrice, currency)} is at or under your ${formatSharePrice(item.targetBuyZone, currency)}.`,
    );
  }
  if (!isKnown(item.signalScore)) {
    parts.push(onPage ? 'This list does not check the score.' : `${item.symbol} has ${NO_SCORE_YET}, so the score gate is not checked.`);
    return parts.join(' ');
  }
  const short = item.targetSignalScore - item.signalScore;
  parts.push(
    short > 0
      ? `Score ${item.signalScore} is ${short} short of ${target(item.targetSignalScore)}.`
      : `Score ${item.signalScore} meets ${target(item.targetSignalScore)}.`,
  );
  return parts.join(' ');
}
