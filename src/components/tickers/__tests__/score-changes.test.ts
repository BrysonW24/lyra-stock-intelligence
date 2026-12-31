import { describe, expect, it } from 'vitest';
import { adjacentSessions } from '@/lib/market-calendar';
import { computeLyraScore, type ScoreInputs } from '@/lib/score-model';
import { scoreChanges } from '../ScoreChanges';

function inputs(i: number): ScoreInputs {
  return {
    rsi14: 30 + i % 26, rsiD1: i % 3 - 1, rsiD2: i % 5 - 2,
    hist: i % 2 - 1, histD1: i % 4 - 2, histD2: i % 5 - 1, macd: i % 3, macdSignal: 1,
    close: 91 + i % 15, sma20: 94 + i % 7, sma50: 100, sma200: 100,
    distFrom60Low: i % 12, volumeRatio: (7 + i % 6) / 10, volume: 100 + i % 3, prevVolume: 101,
  };
}

function read(i: number) {
  const before = computeLyraScore(inputs(i));
  const after = computeLyraScore(inputs(i + 1));
  return {
    symbol: 'TEST', scoredOn: 'daily' as const, scoredDay: '2026-12-11',
    score: after.final, scoreDelta: after.final - before.final, scoreBreakdown: after,
    dailyComparison: { symbol: 'TEST', from: '2026-12-10', to: '2026-12-11', before },
  };
}

describe('daily score attribution', () => {
  it('does not bridge a missing session even when the numbers add up', () => {
    const row = read(1);
    expect(scoreChanges({ ...row, dailyComparison: { ...row.dailyComparison, from: '2026-12-09' } })).toBeNull();
  });

  it('rejects an impossible date even when the numeric components agree', () => {
    const row = read(1);
    expect(scoreChanges({ ...row, scoredDay: '2026-02-30',
      dailyComparison: { ...row.dailyComparison, from: '2026-02-27', to: '2026-02-30' } })).toBeNull();
  });

  it('reconciles 100 synthetic pairs from the scoring engine, including offsetting moves', () => {
    for (let i = 0; i < 100; i++) {
      const row = read(i);
      const result = scoreChanges(row)!;
      expect(result.changes).toHaveLength(5);
      expect(result.changes.reduce((sum, part) => sum + part.points, 0)).toBe(row.scoreDelta);
      for (const { key, points } of result.changes) {
        expect(points).toBe(row.scoreBreakdown[key] - row.dailyComparison.before[key]);
      }
    }
  });

  it('withholds mixed, missing, out-of-range and unreconciled contributions', () => {
    const row = read(1);
    const pair = row.dailyComparison;
    for (const update of [
      { sample: true }, { scoredOn: 'hourly' as const }, { dailyComparison: null }, { scoreDelta: null },
      { scoredDay: pair.from }, { score: row.score + 1 }, { scoreDelta: row.scoreDelta - 1 },
      { dailyComparison: { ...pair, symbol: 'OTHER' } },
      { dailyComparison: { ...pair, before: { ...pair.before, volumeScore: 16 } } },
      { scoreBreakdown: { ...row.scoreBreakdown, macdScore: null } },
    ]) expect(scoreChanges({ ...row, ...update })).toBeNull();
  });

  it('respects exchange holidays, missing sessions and the end of each calendar', () => {
    expect(adjacentSessions('2026-12-24', '2026-12-28', 'US')).toBe(true);
    expect(adjacentSessions('2026-12-24', '2026-12-28', 'ASX')).toBe(false);
    expect(adjacentSessions('2026-12-24', '2026-12-29', 'ASX')).toBe(true);
    expect(adjacentSessions('2026-12-24', '2026-12-29', 'US')).toBe(false);
    expect(adjacentSessions('2029-03-05', '2029-03-06', 'US')).toBe(false);
  });
});
