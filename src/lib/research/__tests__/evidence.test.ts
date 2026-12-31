import { describe, expect, it } from 'vitest';
import { evidenceOf, POINTS } from '../evidence';
import { FACTORS, type CompanyFactors, type Factor, type MissingReason } from '../factors';
import { HORIZONS } from '../horizons';
import { rank } from '../rank';

/** A company with these kinds read, and the rest missing. */
const company = (symbol: string, read: Partial<Record<Factor, number>>, missing: MissingReason = 'not-collected'): CompanyFactors => {
  const readings = FACTORS.map((factor) => {
    const value = read[factor] ?? null;
    return { factor, value, figures: {}, source: 'Somewhere', asOf: value === null ? null : '2026-12-30', publicOn: null, readAt: null, missing: value === null ? missing : null };
  });
  return { symbol, factors: readings.map((reading) => reading.value), readings };
};
const ROWS = [
  company('FULL', Object.fromEntries(FACTORS.map((factor) => [factor, 0]))),
  company('THIN', { news: 1 }),
  company('NONE', {}),
];

describe('evidenceOf', () => {
  it('gives each kind the points the ranking gives it, 100 in all on each horizon', () => {
    for (const horizon of HORIZONS) expect(POINTS[horizon].reduce((sum, points) => sum + points, 0)).toBe(100);
    expect(POINTS['six-month'][FACTORS.indexOf('technical')]).toBe(25);
    expect(POINTS.recovery[FACTORS.indexOf('funds')]).toBe(0);
  });

  it('ranks a company however little was read, with its points beside its place', () => {
    const thin = evidenceOf(ROWS, 'THIN')!.horizons['six-month'];
    const own = rank(ROWS, 'six-month').find((row) => row.symbol === 'THIN')!;
    expect(thin.points).toBe(10);
    expect(thin.place).toEqual({ at: own.rank, of: 2 });
  });

  it('counts a measured nought as read', () => {
    expect(evidenceOf(ROWS, 'FULL')!.horizons.recovery.points).toBe(100);
  });

  it('gives no place with nothing read, and knows a company that was not assessed', () => {
    expect(evidenceOf(ROWS, 'NONE')!.horizons['six-month']).toMatchObject({ points: 0, place: null });
    expect(evidenceOf(ROWS, 'OTHER')).toBeNull();
  });

  it('lists all nine on every horizon, the heaviest first, and the points read add up', () => {
    for (const row of ROWS) for (const horizon of HORIZONS) {
      const { points, parts } = evidenceOf(ROWS, row.symbol)!.horizons[horizon];
      expect(new Set(parts.map((part) => part.factor)).size).toBe(9);
      expect(parts.map((part) => part.points)).toEqual([...parts.map((part) => part.points)].sort((a, b) => b - a));
      expect(parts.filter((part) => !part.missing).reduce((sum, part) => sum + part.points, 0)).toBe(points);
    }
  });
});
