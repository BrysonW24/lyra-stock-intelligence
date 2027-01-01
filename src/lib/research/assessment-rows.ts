/**
 * The one place that knows how a saved assessment is stored (ranking_factor_days: a row a company a day). The forward
 * test reads `Assessment` only, so a change to the table is a change here and nowhere else.
 */
import { knownOnTheDay } from './forward-test';
import { rank } from './rank';

export type RankHorizon = Parameters<typeof rank>[1];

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

/** The columns read here. The table holds each factor's reason, days and figures too. */
export interface FactorDayRow {
  day: string;
  symbol: string;
  /** 0 is the assessment of the day. A correction made afterwards is a new row with 1, 2 and so on. */
  revision: number;
  /** Nine, in the order rank.ts weighs them. Null when it was not measured, never nought. */
  factor_values: readonly (number | null)[];
  /** The name of the factor rules and weights, which changes only when they do. Never the app's release. */
  rules_version: string;
  saved_at: string;
}

/** Their places among the nine. */
const FINANCIAL = 1;
const FROM_PRICE: readonly number[] = [0, 8];
const PLACES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** How many corrections the test read, and how many it left out because they came too late or under other rules. */
export interface Corrections {
  used: number;
  leftOut: number;
}

/**
 * The row each company is tested on for each day: the newest one that was known in time. A correction is read only when
 * it was saved before the next New York session opened, which is before the first price the test buys at, and under the
 * same rules as the day's own row. So nothing learned from a later price can get in. Any other correction is counted
 * and never read, and a correction with no first row behind it is not an assessment.
 */
function testedRows(rows: readonly FactorDayRow[]): { tested: FactorDayRow[]; corrections: Corrections } {
  const keyOf = (row: FactorDayRow) => `${row.day} ${row.symbol}`;
  const held = new Map(rows.filter((row) => row.revision === 0).map((row) => [keyOf(row), row]));
  let inTime = 0;
  for (const row of rows) {
    if (row.revision === 0) continue;
    const now = held.get(keyOf(row));
    if (!now || row.rules_version !== now.rules_version || !knownOnTheDay({ assessedOn: row.day, recordedAt: row.saved_at })) continue;
    inTime += 1;
    if (row.revision > now.revision) held.set(keyOf(row), row);
  }
  return { tested: [...held.values()], corrections: { used: inTime, leftOut: rows.filter((row) => row.revision !== 0).length - inTime } };
}

/**
 * The saved rows as one horizon scores them, each company on the newest row that was known in time (testedRows).
 * `noEvidence` companies had nothing measured for this horizon. A day is scored with the weights in this build, so the
 * forward test is told which version those are and leaves every other day out.
 */
export function assessmentsFor(rows: readonly FactorDayRow[], horizon: RankHorizon): { assessments: Assessment[]; noEvidence: number; corrections: Corrections } {
  const { tested, corrections } = testedRows(rows);
  const assessments = tested.flatMap((row): Assessment[] => {
    const scoreOf = (factors: FactorDayRow['factor_values']) => rank([{ symbol: row.symbol, factors }], horizon).at(0);
    const scored = scoreOf(row.factor_values);
    if (!scored) return [];
    const byPrice = scoreOf(row.factor_values.map((value, place) => (FROM_PRICE.includes(place) ? value : null)));
    return [
      {
        assessedOn: row.day,
        symbol: row.symbol,
        score: scored.score,
        priceScore: byPrice?.score ?? null,
        coverage: scored.coverage,
        financialsRead: scored.factors[FINANCIAL] !== null,
        recordedAt: row.saved_at,
        version: row.rules_version,
      },
    ];
  });
  return { assessments, noEvidence: tested.length - assessments.length, corrections };
}

/**
 * The same companies on the same days, scored with every factor of the horizon counted evenly: the challenger's order
 * (challenger.ts). A factor counts when rank.ts gives it any weight for the horizon, and one that was not measured adds
 * nothing and stays in the count, as it does there. Coverage and the rest stay the ranking's own, so both orders are
 * tested on one set of companies.
 */
export function evenlyWeighted(rows: readonly FactorDayRow[], horizon: RankHorizon): Assessment[] {
  const counts = PLACES.filter((place) => rank([{ symbol: '', factors: PLACES.map((other) => (other === place ? 0 : null)) }], horizon).length > 0);
  const values = new Map(testedRows(rows).tested.map((row) => [`${row.day} ${row.symbol}`, row.factor_values]));
  return assessmentsFor(rows, horizon).assessments.map((assessment) => {
    const saved = values.get(`${assessment.assessedOn} ${assessment.symbol}`) ?? [];
    const sum = counts.reduce((total, place) => {
      const value = saved[place];
      return value == null || !Number.isFinite(value) || Math.abs(value) > 1 ? total : total + value;
    }, 0);
    return { ...assessment, score: 50 + (50 * sum) / counts.length };
  });
}
