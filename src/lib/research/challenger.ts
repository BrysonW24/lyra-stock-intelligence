/**
 * The challenger beside the company ranking: do the weights in rank.ts earn their place, or does counting every factor
 * evenly do better?
 *
 * THE RULE, written down on 1 January 2027, before the first day it counts. It is never tuned to a result: a change
 * takes a new name and a new first day.
 *
 * - WHAT IT IS. "even-1": the same saved factors, each counted evenly (evenlyWeighted in assessment-rows.ts).
 * - FROM. CHALLENGER.from, the first New York session after it was written. Earlier days are never a reading.
 * - A FAIR FIGHT. The same companies, days, prices, periods and costs as the ranking, by the forward test's own code, and
 *   the ranking is tested again over the challenger's days only. The gap is its top fifth less the ranking's.
 * - READ only at the forward test's readings, against the same line for luck.
 * - WHAT WINNING TAKES. All three: the gap is clear of luck, the challenger is itself "ahead" by the forward test's rule,
 *   and its worst period is no worse than the ranking's. That makes it a candidate. It changes nothing by itself: the
 *   owner decides (lyra-evals/MODEL-REGISTRY.md).
 * - A NEW VERSION of the ranking's weights or a factor's rule starts this count again too.
 *
 * Pure: it reads saved rows and the prices it is given.
 */
import { assessmentsFor, evenlyWeighted, type FactorDayRow, type RankHorizon } from './assessment-rows';
import { READINGS, forwardTest, gapOf, type Gap, type Prices } from './forward-test';

export const CHALLENGER = { name: 'even-1', from: '2027-01-04' } as const;

export type ChallengeVerdict = 'too early' | 'not ahead' | 'candidate';

export interface Challenge {
  name: string;
  verdict: ChallengeVerdict;
  /** The first day it was tested on, or null when none is saved yet. */
  from: string | null;
  /** Separate periods that are over, and the reading the verdict rests on. */
  periods: number;
  readAt: number | null;
  /** Its top fifth less the ranking's. Null before the first reading. */
  overRanking: Gap | null;
}

export function challenge(rows: readonly FactorDayRow[], horizon: RankHorizon, version: string, prices: Prices, from: string = CHALLENGER.from): Challenge {
  const counted = rows.filter((row) => row.day >= from);
  const even = forwardTest(evenlyWeighted(counted, horizon), horizon, version, prices);
  const ranking = forwardTest(assessmentsFor(counted, horizon).assessments, horizon, version, prices);
  const { separate, readAt, worstPct } = even.tested;
  const about = { name: CHALLENGER.name, from: even.from, periods: separate.length, readAt };

  const rankingOn = new Map(ranking.tested.days.map((day) => [day.day, day]));
  const pairs = separate.slice(0, readAt ?? 0).flatMap((day) => {
    const same = rankingOn.get(day.day);
    return same ? [{ gap: day.topPct - same.topPct, rankingOverAverage: same.overAverage }] : [];
  });
  const line = READINGS.find((reading) => reading.periods === readAt)?.line;
  if (line === undefined || worstPct === null || pairs.length !== readAt) return { ...about, verdict: 'too early', overRanking: null };

  const overRanking = gapOf(pairs.map((pair) => pair.gap), line);
  const noWorse = worstPct >= Math.min(...pairs.map((pair) => pair.rankingOverAverage));
  return { ...about, verdict: overRanking.clear && even.tested.verdict === 'ahead' && noWorse ? 'candidate' : 'not ahead', overRanking };
}
