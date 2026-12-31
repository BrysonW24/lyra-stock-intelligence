import { describe, expect, it } from 'vitest';
import { planPracticeSale } from '../practice-fifo';

const lots = [
  { id: 'b', entry_time: '2026-12-01T00:00:00Z', quantity: 1.5, fees: 0.3 },
  { id: 'a', entry_time: '2026-12-01T00:00:00Z', quantity: 0.5, fees: 0.1 },
  { id: 'c', entry_time: '2026-12-02T00:00:00Z', quantity: 2, fees: null },
] as const;

describe('practice FIFO plan', () => {
  it('uses id for same-time ties and conserves fractional fees', () => {
    const plan = planPracticeSale(lots, 1.25)!;
    expect(plan.map(p => [p.id, p.sold])).toEqual([['a', 0.5], ['b', 0.75]]);
    for (const piece of plan) {
      const source = lots.find(l => l.id === piece.id)!;
      expect(piece.sold + piece.remaining).toBeCloseTo(source.quantity);
      expect(piece.soldFee + piece.remainingFee).toBeCloseTo(source.fees ?? 0);
    }
  });
  it('handles single and full sales', () => {
    expect(planPracticeSale([lots[0]], 1.5)).toEqual([{ id: 'b', sold: 1.5, remaining: 0, soldFee: 0.3, remainingFee: 0 }]);
    expect(planPracticeSale(lots, 4)?.map(p => p.id)).toEqual(['a', 'b', 'c']);
  });
  it('refuses oversell and invalid input', () => {
    expect(planPracticeSale(lots, 4.01)).toBeNull();
    expect(planPracticeSale(lots, 0)).toBeNull();
    expect(planPracticeSale([{ ...lots[0], fees: -1 }], 1)).toBeNull();
    expect(planPracticeSale([lots[0], lots[0]], 1)).toBeNull();
  });
});
