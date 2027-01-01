/** The ranking against the same factors counted evenly, on the same companies, days and prices. */
import { describe, expect, it } from 'vitest';
import { isTradingDayOn } from '@/lib/market-calendar';
import { tradingDayAfter } from '@/lib/trading/pretend-trades';
import { assessmentsFor, evenlyWeighted, type FactorDayRow } from '../assessment-rows';
import { CHALLENGER, challenge } from '../challenger';
import { predictionSnapshot } from '../prediction-snapshot';
import type { Prices } from '../forward-test';

const after = (day: string, sessions: number) => tradingDayAfter(day, sessions, 'US')!;
const FROM = '2026-01-05';
const names = (letter: string, count: number) => Array.from({ length: count }, (_, i) => `${letter}${String(i).padStart(2, '0')}`);
/** Recovery leans on the first factor (55 of 100). EVEN lead only when all count evenly, RANKED only by the ranking's weights. */
const EVEN = names('E', 6);
const RANKED = names('R', 6);
const REST = names('Z', 18);
const factorsOf = (symbol: string): (number | null)[] =>
  EVEN.includes(symbol) ? [-0.5, 1, null, null, null, null, 1, 1, 1] : RANKED.includes(symbol) ? [1, 0, null, null, null, null, 0, 0, 0] : [0, 0, null, null, null, null, 0, 0, 0];

/** Recovery periods laid end to end: how far EVEN, RANKED and the fund move in each. */
function history(moves: readonly { even: number; ranked: number; fund: number }[]) {
  const rows: FactorDayRow[] = [];
  const closes = new Map<string, number>();
  let day = FROM;
  for (const { even, ranked, fund } of moves) {
    const start = after(day, 1);
    const end = after(start, 20);
    for (const symbol of [...EVEN, ...RANKED, ...REST]) {
      rows.push({ day, symbol, revision: 0, factor_values: factorsOf(symbol),
        figures: { __predictions: predictionSnapshot(symbol, factorsOf(symbol)) },
        rules_version: 'v1', saved_at: `${day}T22:30:00Z` });
      closes.set(`${symbol} ${start}`, 100);
      closes.set(`${symbol} ${end}`, 100 + (EVEN.includes(symbol) ? even : RANKED.includes(symbol) ? ranked : 0));
    }
    closes.set(`QQQ ${start}`, 100);
    closes.set(`QQQ ${end}`, 100 + fund);
    day = end;
  }
  const prices: Prices = { closeOn: (symbol, on) => closes.get(`${symbol} ${on}`) ?? null, finalValue: () => null, readTo: '2099-12-31' };
  return { rows, prices };
}
const fight = (moves: Parameters<typeof history>[0], from = FROM) => {
  const { rows, prices } = history(moves);
  return challenge(rows, 'recovery', 'v1', prices, from);
};
/** Six periods, the fund up in three and down in three. */
const six = (moveOf: (i: number) => { even: number; ranked: number }) => Array.from({ length: 6 }, (_, i) => ({ ...moveOf(i), fund: i % 2 === 0 ? 1 : -1 }));

describe('the challenger’s order', () => {
  it('counts each factor of the horizon evenly, and a missing one adds nothing', () => {
    const [row] = history([{ even: 0, ranked: 0, fund: 0 }]).rows;
    // Recovery weighs five factors: -0.5, 1, 1, 1 and 1 over five is 0.7.
    expect(evenlyWeighted([row!], 'recovery')[0]!.score).toBeCloseTo(85);
    // The other horizons weigh all nine, and four of these were not measured: 3.5 over nine.
    expect(evenlyWeighted([row!], 'six-month')[0]!.score).toBeCloseTo(50 + (50 * 3.5) / 9);
  });

  it('tests the companies the ranking tests, with nothing but the score changed', () => {
    const { rows } = history([{ even: 0, ranked: 0, fund: 0 }]);
    const bare = (all: ReturnType<typeof evenlyWeighted>) => all.map(({ score: _score, ...rest }) => rest);
    expect(bare(evenlyWeighted(rows, 'recovery'))).toEqual(bare(assessmentsFor(rows, 'recovery').assessments));
  });
});

describe('the challenger against the ranking', () => {
  it('starts on a New York session after its rule was written', () => {
    expect(CHALLENGER.from > '2027-01-01').toBe(true);
    expect(isTradingDayOn(CHALLENGER.from, 'US')).toBe(true);
  });

  it('counts no day from before it starts', () => {
    const moves = six(() => ({ even: 10, ranked: 0 }));
    expect(fight(moves, CHALLENGER.from)).toEqual({ name: 'even-1', verdict: 'too early', from: null, periods: 0, readAt: null, overRanking: null });
  });

  it('says nothing before six separate periods', () => {
    expect(fight(six(() => ({ even: 10, ranked: 0 })).slice(0, 5))).toMatchObject({ verdict: 'too early', periods: 5, readAt: null, overRanking: null });
  });

  it('is a candidate when it wins by more than luck, is ahead itself and has no worse a period', () => {
    const answer = fight(six((i) => ({ even: 10 + (i % 3) / 2, ranked: 1 })));
    expect(answer).toMatchObject({ verdict: 'candidate', periods: 6, readAt: 6 });
    // 10, 10.5 and 11, twice, less the ranking's 1.
    expect(answer.overRanking!.meanPct).toBeCloseTo(9.5);
  });

  it('is not ahead when the win could be luck', () => {
    const answer = fight(six((i) => ({ even: i % 2 === 0 ? 12 : 1, ranked: 5 })));
    expect(answer.overRanking).toMatchObject({ clear: false });
    expect(answer.verdict).toBe('not ahead');
  });

  it('is not ahead when it beats the ranking and still loses to the average company', () => {
    const answer = fight(six((i) => ({ even: -5 + (i % 3) / 2, ranked: -20 })));
    expect(answer.overRanking).toMatchObject({ clear: true });
    expect(answer.verdict).toBe('not ahead');
  });

  it('is not ahead when both pick the same companies', () => {
    const { rows, prices } = history(six((i) => ({ even: 10 + (i % 3) / 2, ranked: 0 })));
    const agreed = rows.map((row) => {
      const factor_values = Array(9).fill(EVEN.includes(row.symbol) ? 1 : 0);
      return { ...row, factor_values, figures: { __predictions: predictionSnapshot(row.symbol, factor_values) } };
    });
    expect(challenge(agreed, 'recovery', 'v1', prices, FROM)).toMatchObject({ verdict: 'not ahead', overRanking: { meanPct: 0 } });
  });
});
