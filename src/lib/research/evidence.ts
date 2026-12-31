/**
 * How much evidence is behind a company's place in the ranking: for each horizon, the points of the 100 that were read,
 * what each of the nine kinds is worth there, and where the company stands. Points say how much was read, never how good
 * a company is, and never a chance. Every company with anything read is ranked, however little that is, so a place is
 * never shown without its points (Bryson, 31 Dec 2026).
 */
import { FACTORS, LIMIT_DAYS, type CompanyFactors, type FactorReading } from './factors';
import { HORIZONS, type Horizon } from './horizons';
import { rank } from './rank';

/** What each kind is worth on each horizon, asked of `rank` itself, so the picture can never differ from the ranking. */
const pointsOf = (horizon: Horizon) =>
  FACTORS.map((_, i) => rank([{ symbol: '-', factors: FACTORS.map((_, j) => (i === j ? 1 : null)) }], horizon)[0]?.coverage ?? 0);
export const POINTS: Record<Horizon, readonly number[]> = {
  recovery: pointsOf('recovery'),
  'six-month': pointsOf('six-month'),
  'three-year': pointsOf('three-year'),
};
/** The most any one kind is worth, on any horizon: a bar this long is full. */
const MOST_POINTS = Math.max(...HORIZONS.flatMap((horizon) => POINTS[horizon]));

export interface EvidencePart extends FactorReading {
  points: number;
  /** Its points as a share of the most any kind is worth, from 0 to 1: how long its bar is. */
  length: number;
  /** How old it may be, in days; null when it has no such limit. */
  limitDays: number | null;
}
export interface HorizonEvidence {
  /** Of 100. */
  points: number;
  /** Its place, and out of how many. Null when nothing was read that this horizon counts. */
  place: { at: number; of: number } | null;
  /** All nine, the ones that count for most first. */
  parts: EvidencePart[];
}
export interface Evidence {
  symbol: string;
  horizons: Record<Horizon, HorizonEvidence>;
}

/** One company's evidence, or null when it is not among the companies assessed. */
export function evidenceOf(companies: readonly CompanyFactors[], symbol: string): Evidence | null {
  const company = companies.find((row) => row.symbol === symbol);
  if (!company) return null;
  const on = (horizon: Horizon): HorizonEvidence => {
    const ranked = rank(companies, horizon);
    const own = ranked.find((row) => row.symbol === symbol);
    const parts = company.readings.map((reading, i) => {
      const points = POINTS[horizon][i]!;
      return { ...reading, points, length: points / MOST_POINTS, limitDays: LIMIT_DAYS[reading.factor] ?? null };
    }).sort((a, b) => b.points - a.points);
    return { points: own?.coverage ?? 0, place: own ? { at: own.rank, of: ranked.length } : null, parts };
  };
  return { symbol, horizons: { recovery: on('recovery'), 'six-month': on('six-month'), 'three-year': on('three-year') } };
}
