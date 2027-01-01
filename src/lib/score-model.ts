/**
 * The ONE TypeScript implementation of Lyra's deterministic 0-100 oversold-recovery score.
 *
 * SOURCE OF TRUTH: workers/stock_scanner/signal_engine.py::calculate_score. This file must stay
 * byte-for-byte faithful to it. Two things guard that: contracts/score-golden-vectors.json holds
 * input->score cases that BOTH this function (src/lib/__tests__/score-parity.test.ts) and the
 * Python engine (tests/test_score_parity.py) assert against - so if either language drifts from
 * the shared golden numbers, its own test goes red. The Pine export (src/lib/pine/lyra-strategy.ts)
 * mirrors the same weights.
 *
 * Before this module there were three TS score copies (live-signals scoreSnap, the pine constants,
 * and ad-hoc UI reads). live-signals now delegates here; the pine model asserts the same weights.
 */

/** Raw indicator inputs the score reads. Nulls mean "not enough history" and award nothing. */
export interface ScoreInputs {
  rsi14: number | null;
  rsiD1: number | null;
  rsiD2: number | null;
  macd: number | null;
  macdSignal: number | null;
  hist: number | null;
  histD1: number | null;
  histD2: number | null;
  close: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  distFrom60Low: number | null;
  volumeRatio: number | null;
  volume: number | null;
  /** Previous candle's volume, for the "volume increased" term. Null on the first bar. */
  prevVolume: number | null;
}

export interface ScoreComponents {
  rsiScore: number;
  macdScore: number;
  priceLocationScore: number;
  trendScore: number;
  volumeScore: number;
  final: number;
}

/** Component point weights - the single numeric source for the TS side. Caps: 25/30/15/15/15. */
export const LYRA_SCORE_WEIGHTS = {
  rsi: { band: 10, rising1: 10, rising2: 5, bandLow: 35, bandHigh: 50 },
  macd: { negative: 8, improving1: 12, improving2: 5, belowSignalImproving: 5 },
  price: { lowDistance: 10, lowDistancePct: 10, nearSma50: 5, nearSma50Mult: 1.03 },
  trend: { aboveSma200: 10, nearSma200: 5, nearSma200Mult: 0.95, sma20VsSma50: 5, sma20VsSma50Mult: 0.95 },
  volume: { ratioLow: 5, ratioLowThresh: 0.8, ratioHigh: 5, ratioHighThresh: 1.0, rising: 5 },
} as const;

/** The name of the rules above. The worker stores the same word on every scan (signal_type): change both when a rule or a weight changes.
 * Settled prices (#3320, from the day it merged) kept the name: no rule or weight moved, and about 1 hourly bar in 6,000 scores differently. */
export const SCORE_RULES_VERSION = 'momentum_recovery_v1';

const W = LYRA_SCORE_WEIGHTS;

/** Every rule that can earn points, in the order the engine reads them. The most points add up to 100. */
export const SCORE_RULES = [
  { key: 'rsiBand', part: 'rsiScore', max: W.rsi.band, words: `RSI from ${W.rsi.bandLow} to ${W.rsi.bandHigh}` },
  { key: 'rsiUp1', part: 'rsiScore', max: W.rsi.rising1, words: 'RSI higher than the day before' },
  { key: 'rsiUp2', part: 'rsiScore', max: W.rsi.rising2, words: 'RSI higher than two days before' },
  { key: 'macdBelowZero', part: 'macdScore', max: W.macd.negative, words: 'MACD histogram below zero' },
  { key: 'macdUp1', part: 'macdScore', max: W.macd.improving1, words: 'MACD histogram higher than the day before' },
  { key: 'macdUp2', part: 'macdScore', max: W.macd.improving2, words: 'MACD histogram higher than two days before' },
  { key: 'macdTurning', part: 'macdScore', max: W.macd.belowSignalImproving, words: 'MACD below its signal line while its histogram rises' },
  { key: 'nearLow', part: 'priceLocationScore', max: W.price.lowDistance, words: `Price within ${W.price.lowDistancePct}% of its 60-day low` },
  { key: 'nearSma50', part: 'priceLocationScore', max: W.price.nearSma50, words: 'Price no more than 3% above its 50-day average' },
  { key: 'sma200', part: 'trendScore', max: W.trend.aboveSma200, words: 'Price at or above its 200-day average, or half the points up to 5% below it' },
  { key: 'sma20', part: 'trendScore', max: W.trend.sma20VsSma50, words: '20-day average no more than 5% below the 50-day average' },
  { key: 'volume80', part: 'volumeScore', max: W.volume.ratioLow, words: `Volume at least ${W.volume.ratioLowThresh} times its 20-day average` },
  { key: 'volume100', part: 'volumeScore', max: W.volume.ratioHigh, words: 'Volume at or above its 20-day average' },
  { key: 'volumeUp', part: 'volumeScore', max: W.volume.rising, words: 'Volume higher than the day before' },
] as const;

export type ScoreRuleKey = (typeof SCORE_RULES)[number]['key'];

/**
 * The points each rule earned. Pure. Mirrors calculate_score exactly, including every None/null-skip: a null
 * input awards nothing, never a default. Do not "simplify" a condition here without changing signal_engine.py
 * in lockstep - the golden-vector and rule-boundary tests exist to catch exactly that.
 */
export function scoreRules(v: ScoreInputs): Record<ScoreRuleKey, number> {
  const on = (met: boolean, points: number) => (met ? points : 0);
  const rising = v.histD1 !== null && v.histD1 > 0;
  return {
    rsiBand: on(v.rsi14 !== null && v.rsi14 >= W.rsi.bandLow && v.rsi14 <= W.rsi.bandHigh, W.rsi.band),
    rsiUp1: on(v.rsiD1 !== null && v.rsiD1 > 0, W.rsi.rising1),
    rsiUp2: on(v.rsiD2 !== null && v.rsiD2 > 0, W.rsi.rising2),
    macdBelowZero: on(v.hist !== null && v.hist < 0, W.macd.negative),
    macdUp1: on(rising, W.macd.improving1),
    macdUp2: on(v.histD2 !== null && v.histD2 > 0, W.macd.improving2),
    macdTurning: on(v.macd !== null && v.macdSignal !== null && v.macd < v.macdSignal && rising, W.macd.belowSignalImproving),
    nearLow: on(v.distFrom60Low !== null && v.distFrom60Low <= W.price.lowDistancePct, W.price.lowDistance),
    nearSma50: on(v.close !== null && v.sma50 !== null && v.close <= v.sma50 * W.price.nearSma50Mult, W.price.nearSma50),
    sma200:
      v.close === null || v.sma200 === null ? 0
        : v.close >= v.sma200 ? W.trend.aboveSma200
          : on(v.close >= v.sma200 * W.trend.nearSma200Mult, W.trend.nearSma200),
    sma20: on(v.sma20 !== null && v.sma50 !== null && v.sma20 >= v.sma50 * W.trend.sma20VsSma50Mult, W.trend.sma20VsSma50),
    volume80: on(v.volumeRatio !== null && v.volumeRatio >= W.volume.ratioLowThresh, W.volume.ratioLow),
    volume100: on(v.volumeRatio !== null && v.volumeRatio >= W.volume.ratioHighThresh, W.volume.ratioHigh),
    volumeUp: on(v.prevVolume !== null && v.volume !== null && v.volume > v.prevVolume, W.volume.rising),
  };
}

/** The five parts and the final 0-100 score: the rules' points, added up. */
export function computeLyraScore(v: ScoreInputs): ScoreComponents {
  const earned = scoreRules(v);
  const parts = { rsiScore: 0, macdScore: 0, priceLocationScore: 0, trendScore: 0, volumeScore: 0 };
  for (const { key, part } of SCORE_RULES) parts[part] += earned[key];
  const final = Math.min(parts.rsiScore + parts.macdScore + parts.priceLocationScore + parts.trendScore + parts.volumeScore, 100);
  return { ...parts, final };
}
