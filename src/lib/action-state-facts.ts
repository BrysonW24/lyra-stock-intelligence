import { comparedDelta, comparedText } from '@/lib/score-comparison';
import { isKnown, NO_SCORE_YET } from '@/lib/score-words';
import type { SignalRow } from '@/types/scanner';

/** Facts already supplied with a scanner row; no reader rule or threshold is inferred here. */
export function actionStateFacts(signal: Pick<SignalRow, 'status' | 'score' | 'scoreDelta' | 'scoredOn' | 'dailyComparison'>) {
  return {
    status: signal.status.replaceAll('_', ' '),
    score: isKnown(signal.score) ? `${signal.score}/100` : NO_SCORE_YET,
    // "+3 points", "no change", "first scan" or "no score yet" - never "+0 points".
    change: isKnown(signal.score) && Math.round(comparedDelta(signal) ?? 0) !== 0
      ? `${comparedText(signal)} points`
      : comparedText(signal),
  };
}
