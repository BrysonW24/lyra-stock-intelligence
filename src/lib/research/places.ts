/**
 * Where every scanned company stands on all nine kinds of evidence, for a whole list at once (Signal Radar, Ones to watch
 * and Compare names, mockups/nine-factor-beside-score-v3.html). Made from the same assessment as the stock page's own
 * evidence, so a company never has one place in a list and another on its page. Pure.
 *
 * A place stands beside the daily score and never in its stead: no list is ordered by it.
 */
import type { CompanyFactors, Factor } from './factors';
import { HORIZONS, type Horizon } from './horizons';
import { rank } from './rank';

export interface CompanyPlace {
  /** The kinds of evidence with no value, in the ranking's own order. */
  missing: Factor[];
  /** Its place on each horizon that counts anything read for it. A horizon left out has no place. */
  at: Partial<Record<Horizon, number>>;
  /** Points of the 100 that were read, on each horizon. */
  points: Record<Horizon, number>;
}

export interface Places {
  /** The day of the newest score the assessment holds, YYYY-MM-DD. Null when it holds none. */
  day: string | null;
  /** How many companies each horizon ranked. */
  of: Record<Horizon, number>;
  companies: Record<string, CompanyPlace>;
  /** The horizon this reader last chose, as their account keeps it. Null when it keeps none. */
  view: Horizon | null;
}

const each = <T>(make: (horizon: Horizon) => T) => Object.fromEntries(HORIZONS.map((horizon) => [horizon, make(horizon)])) as Record<Horizon, T>;

export function placesOf(assessed: readonly CompanyFactors[], view: Horizon | null = null): Places {
  const companies: Places['companies'] = Object.fromEntries(
    assessed.map(({ symbol, readings }) => [
      symbol,
      { missing: readings.filter((reading) => reading.missing !== null).map((reading) => reading.factor), at: {}, points: each(() => 0) },
    ]),
  );
  const of = each((horizon) => {
    const ranked = rank(assessed, horizon);
    for (const row of ranked) {
      const company = companies[row.symbol]!;
      company.at[horizon] = row.rank;
      company.points[horizon] = row.coverage;
    }
    return ranked.length;
  });
  const days = assessed.flatMap(({ readings }) => readings.flatMap((reading) => (reading.factor === 'technical' && reading.asOf ? [reading.asOf] : [])));
  return { day: days.sort().at(-1) ?? null, of, companies, view };
}
