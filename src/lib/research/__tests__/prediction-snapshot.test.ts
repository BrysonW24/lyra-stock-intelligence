import { expect, it } from 'vitest';
import { assessmentsFor, evenlyWeighted, type FactorDayRow } from '../assessment-rows';
import { predictionSnapshot } from '../prediction-snapshot';

const values = [0.5, null, null, null, null, null, 0, -1, 1];
const day = (figures?: Record<string, unknown>): FactorDayRow => ({
  day: '2026-01-05', symbol: 'TOY', revision: 0, factor_values: values,
  rules_version: 'factors-1 weights-1', saved_at: '2026-01-05T22:30:00Z', figures,
});

it('replays the saved champion and challenger predictions, not a later rescore of factors', () => {
  const original = predictionSnapshot('TOY', values);
  const frozen = { ...original, recovery: { ...original.recovery!, score: 42, evenScore: 41 } };
  const row = day({ __predictions: frozen });
  expect(assessmentsFor([row], 'recovery').assessments[0]).toMatchObject({ score: 42 });
  expect(evenlyWeighted([row], 'recovery')[0]).toMatchObject({ score: 41 });
  expect(predictionSnapshot('TOY', values).recovery!.score).not.toBe(42);
});

it('keeps missing or malformed historical predictions unavailable', () => {
  for (const figures of [undefined, {}, { __predictions: { recovery: { score: Number.NaN, coverage: 90, priceScore: null, evenScore: 50 } } }]) {
    expect(assessmentsFor([day(figures)], 'recovery')).toMatchObject({ assessments: [], noEvidence: 1 });
  }
});
