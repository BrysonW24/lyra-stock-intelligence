/**
 * The one place that knows how a saved assessment is stored (ranking_factor_days: a row a company, a day and a
 * factor). The forward test reads `Assessment` only, so a change to the table is a change here and nowhere else.
 */
import { rank } from './rank';

export type RankHorizon = Parameters<typeof rank>[1];

/** The name of rank.ts's weights. Change it in the same commit as any weight: days under two names are never mixed. */
export const WEIGHTS_VERSION = 'weights-1';

/** One company on one assessment day, as the forward test reads it. */
export interface Assessment {
  /** The New York day the assessment is for (YYYY-MM-DD), for every company wherever it trades. */
  assessedOn: string;
  symbol: string;
  score: number;
  /** The score from its price alone (technical and downside), or null when neither was read. */
  priceScore: number | null;
  /** Percent of the horizon's weight that was measured, 0 to 100. */
  coverage: number;
  financialsRead: boolean;
  /** When the row was written. */
  recordedAt: string;
  /** The weights and factor rules it was saved under. */
  version: string;
}

/** In the order rank.ts weighs them. */
const FACTOR_ORDER = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'] as const;
type Factor = (typeof FACTOR_ORDER)[number];
const FROM_PRICE: readonly Factor[] = ['technical', 'downside'];

export interface FactorDayRow {
  day: string;
  symbol: string;
  factor: Factor;
  /** Null when it was not measured. Never nought. */
  value: number | null;
  code_version: string;
  saved_at: string;
}

/**
 * The saved rows as one horizon scores them. `noEvidence` companies had nothing measured for it, and `incomplete` ones
 * do not have all nine factors saved. A day is scored with the weights in this build, so the forward test is told which
 * version those are and leaves every other day out.
 */
export function assessmentsFor(rows: readonly FactorDayRow[], horizon: RankHorizon): { assessments: Assessment[]; noEvidence: number; incomplete: number } {
  const days = new Map<string, Map<string, FactorDayRow[]>>();
  for (const row of rows) {
    const day = days.get(row.day) ?? new Map<string, FactorDayRow[]>();
    day.set(row.symbol, [...(day.get(row.symbol) ?? []), row]);
    days.set(row.day, day);
  }
  const assessments: Assessment[] = [];
  let noEvidence = 0;
  let incomplete = 0;
  for (const [assessedOn, companies] of days) {
    const complete = [...companies].filter(([, saved]) => saved.length === FACTOR_ORDER.length && new Set(saved.map((row) => row.factor)).size === FACTOR_ORDER.length);
    incomplete += companies.size - complete.length;
    const valuesOf = (saved: readonly FactorDayRow[], kept: readonly Factor[]) =>
      FACTOR_ORDER.map((factor) => (kept.includes(factor) ? (saved.find((row) => row.factor === factor)?.value ?? null) : null));
    const ranked = rank(complete.map(([symbol, saved]) => ({ symbol, factors: valuesOf(saved, FACTOR_ORDER) })), horizon);
    const byPrice = new Map(rank(complete.map(([symbol, saved]) => ({ symbol, factors: valuesOf(saved, FROM_PRICE) })), horizon).map((item) => [item.symbol, item.score]));
    noEvidence += complete.length - ranked.length;
    for (const { symbol, score, coverage, factors } of ranked) {
      const saved = companies.get(symbol)!;
      assessments.push({
        assessedOn,
        symbol,
        score,
        priceScore: byPrice.get(symbol) ?? null,
        coverage,
        financialsRead: factors[FACTOR_ORDER.indexOf('financial')] !== null,
        // The last of its nine rows: until then the score could not be worked out.
        recordedAt: saved.reduce((last, row) => (Date.parse(row.saved_at) > Date.parse(last) ? row.saved_at : last), saved[0].saved_at),
        version: saved[0].code_version,
      });
    }
  }
  return { assessments, noEvidence, incomplete };
}
