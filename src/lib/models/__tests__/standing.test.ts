/** contracts/model-standing.json: which models may order companies. A mistyped line must be caught here, not on the page. */
import { describe, expect, it } from 'vitest';
import contract from '../../../../contracts/model-standing.json';
import { stoppedModel, type OrderingModel } from '../standing';

describe('the models that order companies', () => {
  it('names both, each either free to order or stopped from a real day', () => {
    expect(Object.keys(contract.models).sort()).toEqual(['company-ranking', 'emerging-winner']);
    for (const model of Object.keys(contract.models) as OrderingModel[]) {
      const stopped = stoppedModel(model);
      if (stopped === null) continue;
      expect(stopped.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${stopped.on}T00:00:00Z`).toISOString().slice(0, 10)).toBe(stopped.on);
    }
  });
});
