import { hasComparableScore } from '@/components/radar/comparable-score';
import { NOT_COMPARED } from '@/lib/score-comparison';
import { FIRST_SCAN, NO_CHANGE, NO_SCORE_YET, isKnown, scoreText } from '@/lib/score-words';
import { figuresShown, type TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';

/**
 * The score as a row's lead figure, over its change: "84" and "+9 pts". A change is given only where the two scores can be
 * set side by side, by the rule of the opened score. An example beside real rows has neither.
 */
export function rowScore(signal: SignalRow, mode: TickerPageMode): { value: string; sub?: string; tone: 'up' | 'down' | 'flat' } {
  if (!figuresShown(signal, mode)) return { value: '-', tone: 'flat' };
  if (!isKnown(signal.score)) return { value: '-', sub: NO_SCORE_YET, tone: 'flat' };
  const value = scoreText(signal.score);
  if (!isKnown(signal.scoreDelta)) return { value, sub: FIRST_SCAN, tone: 'flat' };
  // An example's change is made up with its score, so there is no earlier day to hold it against.
  if (!signal.sample && !hasComparableScore(signal, mode !== 'supabase')) return { value, sub: NOT_COMPARED, tone: 'flat' };
  const points = Math.round(signal.scoreDelta);
  if (points === 0) return { value, sub: NO_CHANGE, tone: 'flat' };
  return { value, sub: `${points > 0 ? '+' : '-'}${Math.abs(points)} ${Math.abs(points) === 1 ? 'pt' : 'pts'}`, tone: points > 0 ? 'up' : 'down' };
}
