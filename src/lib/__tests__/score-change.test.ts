import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScoreChanges } from '@/components/tickers/ScoreChanges';
import { adjacentSessions, exchangeOf } from '@/lib/market-calendar';
import { computeLyraScore, LYRA_SCORE_WEIGHTS, SCORE_RULES, SCORE_RULES_VERSION, scoreRules, type ScoreInputs, type ScoreRuleKey } from '@/lib/score-model';
import { comparedDelta, comparedText } from '@/lib/score-comparison';
import { partsAfter, scoreChanges, whyNotSplit } from '@/lib/score-change';
import type { ScoreBreakdown, SignalRow } from '@/types/scanner';
import boundaries from '../../../contracts/score-rule-boundaries.json';
import real from './fixtures/score-pairs-100.json';

const RULES = { before: SCORE_RULES_VERSION, after: SCORE_RULES_VERSION };

function inputs(i: number): ScoreInputs {
  return {
    rsi14: 30 + i % 26, rsiD1: i % 3 - 1, rsiD2: i % 5 - 2,
    hist: i % 2 - 1, histD1: i % 4 - 2, histD2: i % 5 - 1, macd: i % 3, macdSignal: 1,
    close: 91 + i % 15, sma20: 94 + i % 7, sma50: 100, sma200: 100,
    distFrom60Low: i % 12, volumeRatio: (7 + i % 6) / 10, volume: 100 + i % 3, prevVolume: 101,
  };
}

function movedBetween(from: ScoreInputs, to: ScoreInputs) {
  const [was, now] = [scoreRules(from), scoreRules(to)];
  return SCORE_RULES.flatMap(({ key }) => (was[key] === now[key] ? [] : [{ rule: key, before: was[key], after: now[key] }]));
}

const read = (i: number) => pairOf(inputs(i), inputs(i + 1));

function pairOf(from: ScoreInputs, to: ScoreInputs) {
  const before = computeLyraScore(from);
  const after = computeLyraScore(to);
  return {
    symbol: 'TEST', scoredOn: 'daily' as const, scoredDay: '2026-12-11',
    score: after.final, scoreDelta: after.final - before.final, scoreBreakdown: after,
    dailyComparison: { symbol: 'TEST', from: '2026-12-10', to: '2026-12-11', before, rules: RULES, moved: movedBetween(from, to) },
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
      for (const part of result.changes) {
        expect(part.rules.reduce((sum, rule) => sum + rule.points, 0)).toBe(part.points);
      }
    }
  });

  it('accounts for every point between 100 pairs of real trading days in a row', () => {
    expect(real.pairs).toHaveLength(100);
    const partsOf = (points: number[]) => Object.fromEntries(real.parts.map((part, i) => [part, points[i]!])) as Record<keyof ScoreBreakdown, number>;
    real.pairs.forEach((pair, i) => {
      const where = `${pair.symbol} ${pair.to}`;
      expect(adjacentSessions(pair.from, pair.to, exchangeOf(pair.symbol)), where).toBe(true);
      // The file runs day after day, so a day's earlier score is the one the day before was given itself.
      const last = real.pairs[i - 1];
      if (last?.symbol === pair.symbol) expect([pair.from, pair.before], where).toEqual([last.to, last.after]);

      const result = scoreChanges({
        symbol: pair.symbol, scoredOn: 'daily', scoredDay: pair.to, score: pair.score, scoreDelta: pair.change, scoreBreakdown: partsOf(pair.after),
        dailyComparison: {
          symbol: pair.symbol, from: pair.from, to: pair.to, before: partsOf(pair.before), rules: { before: real.rules, after: real.rules },
          moved: pair.moved.map(([rule, before, after]) => ({ rule: rule as ScoreRuleKey, before: before as number, after: after as number })),
        },
      });
      expect(result, where).not.toBeNull();
      expect(result!.changes.map(({ key }) => key).sort(), where).toEqual([...real.parts].sort());
      expect(result!.changes.reduce((sum, { points }) => sum + points, 0), where).toBe(pair.change);
      for (const { key, points, rules } of result!.changes) {
        const at = real.parts.indexOf(key);
        expect(points, where).toBe(pair.after[at]! - pair.before[at]!);
        expect(rules.reduce((sum, rule) => sum + rule.points, 0), where).toBe(points);
      }
    });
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

  it.each(boundaries.cases.map((each) => [`${each.rule} ${JSON.stringify(each.on)}`, each] as const))('names the rule crossed exactly on its edge: %s', (_, each) => {
    const blank = Object.fromEntries(Object.keys(inputs(0)).map((key) => [key, null])) as unknown as ScoreInputs;
    const result = scoreChanges(pairOf({ ...blank, ...each.off }, { ...blank, ...each.on }))!;
    expect(result.delta).toBe(each.points);
    const named = result.changes.flatMap(({ rules }) => rules);
    expect(named.map(({ rule }) => rule)).toEqual([each.rule]);
    expect(named[0].points).toBe(each.points);
  });

  it('shows a rule that stopped paying by its points, so its words are never read as what happened', () => {
    const was = { ...inputs(0), rsiD1: 1, close: 101 };
    const row = pairOf(was, { ...was, rsiD1: -1, close: 97 });
    const text = renderToStaticMarkup(createElement(ScoreChanges, { signal: row as unknown as SignalRow })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('RSI higher than the day before: 10 to 0 points');
    expect(text).toContain('or half the points up to 5% below it: 10 to 5 points');
    expect(text).not.toMatch(/(Gained|Lost) \d/);
  });

  describe('the reading beside a part that moved', () => {
    // TEAM and PTC on 31 Dec 2026: five points went because RSI was no longer above the day two before.
    const row = (rsi: number, before: number, twoBefore: number | undefined, [was, now]: [number, number], rule: ScoreRuleKey = 'rsiUp2') => {
      const same = { macdScore: 0, priceLocationScore: 0, trendScore: 0, volumeScore: 0 };
      return {
        symbol: 'TEAM', scoredOn: 'daily' as const, scoredDay: '2026-12-11', score: now, scoreDelta: now - was, rsi, scoreBreakdown: { rsiScore: now, ...same },
        dailyComparison: {
          symbol: 'TEAM', from: '2026-12-10', to: '2026-12-11', before: { rsiScore: was, ...same }, rules: RULES,
          moved: was === now ? [] : [{ rule, before: was, after: now }],
          readings: { rsi: before, macdHistogram: null, distanceFromLow: null, priceVsSma200: null, volumeRatio: null },
          ...(twoBefore === undefined ? {} : { twoBefore: { rsi: twoBefore, macdHistogram: 0 } }),
        },
      };
    };
    const rsiOf = (...given: Parameters<typeof row>) => scoreChanges(row(...given))!.changes.find(({ key }) => key === 'rsiScore')!.reading;

    it.each([
      ['a fall too small for one decimal', 39.553641, 39.59425, 40.910539, 'RSI 39.59 to 39.55, with 40.91 two days before'],
      ['a level day', 63.108839, 63.108839, 63.688966, 'RSI 63.1 to 63.1, with 63.7 two days before'],
    ])('shows what the rule compared with: %s', (_, now, before, twoBefore, words) => {
      expect(rsiOf(now, before, twoBefore, [5, 0])).toBe(words);
    });

    it('leaves the day two before out when no rule that looks at it moved', () => {
      expect(rsiOf(39.553641, 39.59425, 40.910539, [10, 0], 'rsiUp1')).toBe('RSI 39.59 to 39.55');
      expect(rsiOf(39.553641, 39.59425, 40.910539, [5, 5])).toBe('RSI 39.6 to 39.6');
    });

    it('still gives both days when the day two before was not kept', () => {
      expect(rsiOf(39.553641, 39.59425, undefined, [5, 0])).toBe('RSI 39.59 to 39.55');
    });
  });

  it('has a boundary for every rule, and rules that add up to 100', () => {
    expect(new Set(boundaries.cases.map(({ rule }) => rule))).toEqual(new Set(SCORE_RULES.map(({ key }) => key)));
    expect(SCORE_RULES.reduce((sum, { max }) => sum + max, 0)).toBe(100);
  });

  it('pins the weights to the name of the rules: a new weight needs a new name, here and in the worker', () => {
    expect(SCORE_RULES_VERSION).toBe('momentum_recovery_v1');
    expect(LYRA_SCORE_WEIGHTS).toEqual({
      rsi: { band: 10, rising1: 10, rising2: 5, bandLow: 35, bandHigh: 50 },
      macd: { negative: 8, improving1: 12, improving2: 5, belowSignalImproving: 5 },
      price: { lowDistance: 10, lowDistancePct: 10, nearSma50: 5, nearSma50Mult: 1.03 },
      trend: { aboveSma200: 10, nearSma200: 5, nearSma200Mult: 0.95, sma20VsSma50: 5, sma20VsSma50Mult: 0.95 },
      volume: { ratioLow: 5, ratioLowThresh: 0.8, ratioHigh: 5, ratioHighThresh: 1.0, rising: 5 },
    });
  });

  it('refuses scores from different rules, or from rules that are not known, and says so', () => {
    const row = read(1);
    for (const rules of [{ before: 'older', after: SCORE_RULES_VERSION }, { before: 'older', after: 'older' }]) {
      const mixed = { ...row, dailyComparison: { ...row.dailyComparison, rules } };
      expect(scoreChanges(mixed)).toBeNull();
      expect(whyNotSplit(mixed)).toContain('rules changed');
    }
    const unknown = { ...row, dailyComparison: { ...row.dailyComparison, rules: undefined } };
    expect(scoreChanges(unknown)).toBeNull();
    expect(whyNotSplit(unknown)).toContain('not known');
  });

  it('withholds a part whose named rules do not account for its whole move', () => {
    const row = read(1);
    const moved = [{ rule: 'rsiBand' as ScoreRuleKey, before: 0, after: 3 }];
    expect(scoreChanges({ ...row, dailyComparison: { ...row.dailyComparison, moved } })).toBeNull();
  });

  it('says why a change is not split, and nothing when it is', () => {
    const row = read(1);
    expect(whyNotSplit(row)).toBeNull();
    expect(whyNotSplit({ ...row, sample: true })).toBeNull();
    expect(whyNotSplit({ ...row, scoreDelta: null })).toContain('first score');
    expect(whyNotSplit({ ...row, dailyComparison: null })).toContain('trading day before');
    expect(whyNotSplit({ ...row, scoreDelta: row.scoreDelta - 1 })).toContain('different total');
  });

  it('splits a stored scan from the parts the worker kept, never across a gap in trading days', () => {
    const { dailyComparison: pair, ...rest } = read(1);
    const scan = (from: string, to: string) => ({
      ...rest, scoredOn: undefined, scanComparison: { from, to, rules: RULES, before: pair.before },
    });
    const sameDay = scoreChanges(scan('2026-12-11T15:30:00Z', '2026-12-11T16:30:00Z'))!;
    expect(sameDay.basis).toBe('scan');
    expect(sameDay.changes.reduce((sum, { points }) => sum + points, 0)).toBe(rest.scoreDelta);
    // Friday's last bar to Monday's first.
    expect(scoreChanges(scan('2026-12-11T20:30:00Z', '2026-12-14T14:30:00Z'))).not.toBeNull();
    const gap = scan('2026-12-10T20:30:00Z', '2026-12-14T14:30:00Z');
    expect(scoreChanges(gap)).toBeNull();
    expect(whyNotSplit(gap)).toContain('in a row');
    expect(scoreChanges(scan('2026-12-11T16:30:00Z', '2026-12-11T16:30:00Z'))).toBeNull();
  });

  it('puts the parts that moved in one phrase, and nothing for a change it cannot split', () => {
    const blank = { ...inputs(0), rsi14: 60, volumeRatio: 0.5 };
    const row = pairOf(blank, { ...blank, rsi14: 40 });
    expect(partsAfter(row)).toBe(': Selling pressure +10');
    expect(partsAfter({ ...row, dailyComparison: null })).toBe('');
    expect(partsAfter(undefined)).toBe('');
  });

  it('prints no change on a row whose earlier close is not the trading day before', () => {
    const row = read(1);
    expect(comparedDelta(row)).toBe(row.scoreDelta);
    expect(comparedDelta({ ...row, dailyComparison: null })).toBeNull();
    expect(comparedText({ ...row, dailyComparison: null })).toBe('not compared');
    expect(comparedText({ ...row, scoreDelta: null, dailyComparison: null })).toBe('first scan');
  });
});
