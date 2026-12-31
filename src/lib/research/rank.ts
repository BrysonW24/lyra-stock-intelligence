export type RankingInput = { symbol: string; factors: readonly (number | null)[] };
/** Coverage is the percentage of horizon weight backed by measured factors. */
export type Ranked = RankingInput & { score: number; coverage: number; rank: number };
type Horizon = 'recovery' | 'six-month' | 'three-year';

/** The name of the weights below. Change it in the same commit as any weight, or how `rank` adds them up: saved results are only comparable under one name. */
export const WEIGHTS_VERSION = 'weights-1';

// Technical, financial, funds, insiders, awards, chain, theme, news, downside resilience.
const weights = {
  recovery: [55, 5, 0, 0, 0, 0, 10, 10, 20],
  'six-month': [25, 20, 8, 7, 3, 5, 10, 10, 12],
  'three-year': [10, 40, 5, 5, 3, 8, 7, 7, 15],
} as const;

/** Research only. Keep the full denominator even when a signed factor is missing. */
export function rank(rows: readonly RankingInput[], horizon: Horizon): Ranked[] {
  const ranked: Ranked[] = [];
  for (const row of rows) {
    let coverage = 0;
    let weighted = 0;
    const factors = weights[horizon].map((weight, index) => {
      const value = row.factors[index];
      if (value == null || !Number.isFinite(value) || Math.abs(value) > 1) return null;
      coverage += weight;
      weighted += weight * value;
      return value;
    });
    if (coverage > 0) ranked.push({ symbol: row.symbol, factors, score: 50 + weighted / 2, coverage, rank: 0 });
  }
  ranked.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  ranked.forEach((row, i) => { row.rank = i + 1; });
  return ranked;
}
