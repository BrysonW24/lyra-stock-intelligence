/** The ranking and parallel equal-weight challenger as they stood when a factor day was saved. */
import { rank } from './rank';

export const PREDICTION_HORIZONS = ['recovery', 'six-month', 'three-year'] as const;
export type PredictionHorizon = (typeof PREDICTION_HORIZONS)[number];
export interface FrozenPrediction {
  score: number;
  coverage: number;
  priceScore: number | null;
  evenScore: number;
}
export type PredictionSnapshot = Record<PredictionHorizon, FrozenPrediction | null>;

const PRICE_PLACES = new Set([0, 8]);
const PLACES = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
const countedFor = (horizon: PredictionHorizon) =>
  PLACES.filter((place) => rank([{ symbol: '', factors: PLACES.map((other) => other === place ? 0 : null) }], horizon).length > 0);
const counted: Record<PredictionHorizon, readonly number[]> = {
  recovery: countedFor('recovery'),
  'six-month': countedFor('six-month'),
  'three-year': countedFor('three-year'),
};

export function predictionSnapshot(symbol: string, values: readonly (number | null)[]): PredictionSnapshot {
  if (values.length !== PLACES.length) throw new Error('A prediction needs nine factors');
  return Object.fromEntries(PREDICTION_HORIZONS.map((horizon) => {
    const scored = rank([{ symbol, factors: values }], horizon)[0];
    if (!scored) return [horizon, null];
    const price = rank([{ symbol, factors: values.map((value, place) => PRICE_PLACES.has(place) ? value : null) }], horizon)[0];
    const included = counted[horizon];
    const sum = included.reduce((total, place) => {
      const value = values[place];
      return value == null || !Number.isFinite(value) || Math.abs(value) > 1 ? total : total + value;
    }, 0);
    return [horizon, { score: scored.score, coverage: scored.coverage,
      priceScore: price?.score ?? null, evenScore: 50 + (50 * sum) / included.length }];
  })) as PredictionSnapshot;
}

/** Old or malformed rows have no usable frozen prediction. Never silently rescore them with new weights. */
function predictionBlock(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const block = (raw as Record<string, unknown>).__predictions;
  if (!block || typeof block !== 'object' || Array.isArray(block)) return null;
  return block as Record<string, unknown>;
}

function parsePrediction(row: unknown): FrozenPrediction | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const { score, coverage, priceScore, evenScore } = row as Record<string, unknown>;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100 ||
      typeof coverage !== 'number' || !Number.isFinite(coverage) || coverage <= 0 || coverage > 100 ||
      !(priceScore === null || typeof priceScore === 'number' && Number.isFinite(priceScore) && priceScore >= 0 && priceScore <= 100) ||
      typeof evenScore !== 'number' || !Number.isFinite(evenScore) || evenScore < 0 || evenScore > 100) return null;
  return { score, coverage, priceScore, evenScore };
}

export function hasPredictionSnapshot(raw: unknown): boolean {
  const block = predictionBlock(raw);
  return block !== null && PREDICTION_HORIZONS.every((horizon) =>
    Object.hasOwn(block, horizon) && (block[horizon] === null || parsePrediction(block[horizon]) !== null));
}

export function readPrediction(raw: unknown, horizon: PredictionHorizon): FrozenPrediction | null {
  const block = predictionBlock(raw);
  return block ? parsePrediction(block[horizon]) : null;
}
