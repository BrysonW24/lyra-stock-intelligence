import { adjacentSessions, exchangeOf, type Exchange } from '@/lib/market-calendar';
import { SCORE_COMPONENTS } from '@/lib/score-breakdown';
import { isPreviousTradingDay } from '@/lib/score-comparison';
import { SCORE_RULES, SCORE_RULES_VERSION, type ScoreRuleKey } from '@/lib/score-model';
import { isKnown } from '@/lib/score-words';
import type { ScoreBreakdown, ScoreReadings, SignalRow } from '@/types/scanner';

/**
 * Why a score changed: one calculation, for the ticker, the radar and the daily brief. It works nothing out from
 * prices. It takes the points the engine gave on both reads, and only answers when they add up to the change shown.
 */

export type ScoreChangeRow = Pick<SignalRow, 'symbol' | 'score' | 'scoreDelta' | 'scoredOn' | 'scoredDay' | 'sample' | 'scoreBreakdown' | 'dailyComparison' | 'scanComparison' | 'savedScoreDiffers'>
  & Partial<Pick<SignalRow, 'rsi' | 'macdHistogram' | 'distanceFromLow' | 'priceVsSma200' | 'volumeRatio'>>;

export const FACTOR_NAMES: Record<keyof ScoreBreakdown, string> = {
  rsiScore: 'Selling pressure',
  macdScore: 'Momentum',
  priceLocationScore: 'Price position',
  trendScore: 'Trend',
  volumeScore: 'Trading volume',
};

export interface FactorChange {
  key: keyof ScoreBreakdown;
  before: number;
  after: number;
  points: number;
  /** The rules that gained or lost points. Empty when nothing moved, or for a stored scan, which keeps no rules. */
  rules: { rule: ScoreRuleKey; words: string; before: number; after: number; points: number }[];
  /** "RSI 33.9 to 36.2". Absent when the earlier reading was not kept. */
  reading?: string;
}

export interface ScoreChange {
  basis: 'daily' | 'scan';
  from: string;
  to: string;
  delta: number;
  /** Largest move first. */
  changes: FactorChange[];
}

export const signedPoints = (n: number) => (n > 0 ? `+${n}` : String(n));

const figure = (n: number | null | undefined, digits: number) => (isKnown(n) ? n.toFixed(digits) : 'not measured');

/** The most decimals a reading is given, to tell it from the one it is compared with. */
const MOST_DIGITS = 4;

/** Enough decimals to tell two readings apart, from `digits` up. Two that are level stay at `digits`. */
function digitsApart(a: number | null | undefined, b: number | null | undefined, digits: number): number {
  for (let at = digits; at <= MOST_DIGITS; at++) if (figure(a, at) !== figure(b, at)) return at;
  return digits;
}

/**
 * What the engine read for one part, on the day before and on the day. Where the part's points moved, the two are told
 * apart: "RSI 39.6 to 39.6" beside five lost points gave no cause. Where a rule that looks two days back moved, that
 * day's reading is given too, because it is the one the rule compares with.
 */
function readingWords(signal: ScoreChangeRow, was: ScoreReadings, key: keyof ScoreBreakdown, points: number, rules: FactorChange['rules']): string {
  const twoBefore = signal.dailyComparison?.twoBefore;
  const read = (name: string, before: number | null, after: number | null | undefined, least: number, unit = '', earlier?: number | null, looksBack?: ScoreRuleKey) => {
    const back = isKnown(earlier) && rules.some(({ rule }) => rule === looksBack) ? earlier : null;
    const digits = points === 0 ? least : Math.max(digitsApart(before, after, least), back === null ? least : digitsApart(back, after, least));
    const words = (n: number | null | undefined) => `${figure(n, digits)}${isKnown(n) ? unit : ''}`;
    return `${name} ${words(before)} to ${words(after)}${back === null ? '' : `, with ${words(back)} two days before`}`;
  };
  switch (key) {
    case 'rsiScore': return read('RSI', was.rsi, signal.rsi, 1, '', twoBefore?.rsi, 'rsiUp2');
    case 'macdScore': return read('MACD histogram', was.macdHistogram, signal.macdHistogram, 2, '', twoBefore?.macdHistogram, 'macdUp2');
    case 'priceLocationScore': return read('Above its 60-day low:', was.distanceFromLow, signal.distanceFromLow, 1, '%');
    case 'trendScore': return read('Against its 200-day average:', was.priceVsSma200, signal.priceVsSma200, 1, '%');
    case 'volumeScore': return read('Times its 20-day average volume:', was.volumeRatio, signal.volumeRatio, 2);
  }
}

/** YYYY-MM-DD where each exchange is. Kept, because every scanned row is read through it. */
const dayIn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const EXCHANGE_DAY: Record<Exchange, Intl.DateTimeFormat> = { US: dayIn('America/New_York'), ASX: dayIn('Australia/Sydney') };

/** Two stored scans may stand beside each other on one trading day or across two that follow on, never over a gap. */
export function scansFollowOn(symbol: string, from: string, to: string): boolean {
  const [start, end] = [new Date(from), new Date(to)];
  if (!(start.getTime() < end.getTime())) return false;
  const exchange = exchangeOf(symbol);
  const [first, last] = [EXCHANGE_DAY[exchange].format(start), EXCHANGE_DAY[exchange].format(end)];
  return first === last || adjacentSessions(first, last, exchange);
}

type Pair = { basis: 'daily' | 'scan'; from: string; to: string; before: ScoreBreakdown };

function pairOf(signal: ScoreChangeRow): Pair | string {
  const daily = signal.scoredOn === 'daily';
  const pair = daily ? signal.dailyComparison : signal.scanComparison;
  if (!pair) return daily ? 'Lyra has no score for the trading day before, so this change is not split into points.' : 'The points of the earlier scan were not kept, so this change is not split into points.';
  const followsOn = daily ? isPreviousTradingDay(signal) : scansFollowOn(signal.symbol, pair.from, pair.to);
  if (!followsOn) return 'The two scores are not from trading days in a row, so this change is not split into points.';
  if (!pair.rules) return 'The rules behind the earlier score are not known, so this change is not split into points.';
  if (pair.rules.before !== pair.rules.after || pair.rules.after !== SCORE_RULES_VERSION) {
    return 'The scoring rules changed between the two scores, so this change is not split into points.';
  }
  return { basis: daily ? 'daily' : 'scan', from: pair.from, to: pair.to, before: pair.before };
}

function bridge(signal: ScoreChangeRow, pair: Pair): ScoreChange | null {
  const daily = pair.basis === 'daily' ? signal.dailyComparison : null;
  const changes: FactorChange[] = [];
  let sum = 0;
  let delta = 0;
  for (const { key, max } of SCORE_COMPONENTS) {
    const before = pair.before[key];
    const after = signal.scoreBreakdown[key];
    if (before === null || after === null || !Number.isInteger(before) || !Number.isInteger(after)
        || before < 0 || after < 0 || before > max || after > max) return null;
    const rules = (daily?.moved ?? []).flatMap((move) => {
      const rule = SCORE_RULES.find((each) => each.key === move.rule && each.part === key);
      return rule ? [{ rule: rule.key, words: rule.words, before: move.before, after: move.after, points: move.after - move.before }] : [];
    });
    // The rules named must account for the whole of the part's move, or none of it is explained.
    if (daily?.moved && rules.reduce((total, rule) => total + rule.points, 0) !== after - before) return null;
    sum += after;
    delta += after - before;
    changes.push({ key, before, after, points: after - before, rules, ...(daily?.readings ? { reading: readingWords(signal, daily.readings, key, after - before, rules) } : {}) });
  }
  if (sum !== signal.score || delta !== signal.scoreDelta) return null;
  return { basis: pair.basis, from: pair.from, to: pair.to, delta, changes: changes.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)) };
}

/** The change, part by part, or null when the two scores cannot be compared or the parts do not add up. */
export function scoreChanges(signal: ScoreChangeRow): ScoreChange | null {
  if (signal.sample || !isKnown(signal.score) || !isKnown(signal.scoreDelta)) return null;
  const pair = pairOf(signal);
  return typeof pair === 'string' ? null : bridge(signal, pair);
}

/** Why a known change is not split into points. Null when it is, and when there is no change to explain. */
export function whyNotSplit(signal: ScoreChangeRow): string | null {
  if (signal.sample || !isKnown(signal.score)) return null;
  if (!isKnown(signal.scoreDelta)) return 'This is the first score, so there is no earlier one to compare it with.';
  if (signal.savedScoreDiffers) return 'The score saved for one of these days no longer matches its figures, so this change is not split into points.';
  const pair = pairOf(signal);
  if (typeof pair === 'string') return pair;
  return bridge(signal, pair) ? null : 'The parts of the two scores give a different total from this change, so they are not shown.';
}

/** ": Momentum +8, Trading volume -2", to follow a change in a sentence. Empty when it cannot be split or nothing moved. */
export function partsAfter(signal: ScoreChangeRow | undefined): string {
  const moved = signal ? scoreChanges(signal)?.changes.filter(({ points }) => points !== 0) ?? [] : [];
  return moved.length ? `: ${moved.map(({ key, points }) => `${FACTOR_NAMES[key]} ${signedPoints(points)}`).join(', ')}` : '';
}

/** "2026-12-10", or a stored scan's own time as "2026-12-11 15:30 UTC". */
const endOf = (at: string) => (at.length === 10 ? at : `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`);

/**
 * A rule as a model is given it: its points before and after, as the stock page shows them, and whether the test it
 * names is still met. A rule's name says what earns the points. Written as "Volume higher than the day before -5" it
 * read as what happened, and an answer said volume "was higher than the day before" on a day the rule stopped being
 * true (live walk of 1 January 2027).
 */
function ruleWords({ rule, words, before, after }: FactorChange['rules'][number]): string {
  const most = SCORE_RULES.find((each) => each.key === rule)?.max;
  const met = after === 0 ? ', so this test is no longer met' : before === 0 && after === most ? ', so this test is now met' : '';
  return `rule "${words}": ${before} to ${after} points${met}`;
}

/**
 * What the stock page says about a change, on one line for Ask: the two days, then each part that moved with its
 * rules and readings. When the change is not split, the reason. Null for a sample row or a name with no score.
 */
export function changeFacts(signal: ScoreChangeRow): string | null {
  const change = scoreChanges(signal);
  if (!change) return whyNotSplit(signal);
  const moved = change.changes.filter(({ points }) => points !== 0);
  const parts = moved.map(({ key, points, rules, reading }) => {
    const behind = [...rules.map(ruleWords), ...(reading ? [reading] : [])];
    return `${FACTOR_NAMES[key]} ${signedPoints(points)}${behind.length ? ` (${behind.join('; ')})` : ''}`;
  });
  return `Score change from ${endOf(change.from)} to ${endOf(change.to)}: ${parts.length ? parts.join(', ') : 'no part gained or lost points'}.`;
}
