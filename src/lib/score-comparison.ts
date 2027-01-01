import type { SignalRow } from '@/types/scanner';
import { adjacentSessions, exchangeOf } from '@/lib/market-calendar';
import { changeText, isKnown, scorePhrase, scoreText } from '@/lib/score-words';

function dated(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const value = new Date(day + 'T00:00:00Z');
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day;
}

// The preceding available close may be several sessions earlier after a data gap.
export function isPreviousTradingDay(signal: Pick<SignalRow, 'symbol' | 'scoredDay' | 'dailyComparison'>): boolean {
  const pair = signal.dailyComparison;
  return !!pair && pair.symbol === signal.symbol && pair.to === signal.scoredDay
    && dated(pair.from) && dated(pair.to)
    && adjacentSessions(pair.from, pair.to, exchangeOf(signal.symbol));
}

/** The two scores were worked out by different scoring rules, so the difference between them is not a change in the stock. Unknown rules are not a difference. */
export function rulesChanged(signal: Pick<SignalRow, 'scoredOn' | 'dailyComparison' | 'scanComparison'>): boolean {
  const rules = (signal.scoredOn === 'daily' ? signal.dailyComparison : signal.scanComparison)?.rules;
  return !!rules?.before && !!rules.after && rules.before !== rules.after;
}

/** What a row says in place of its change when the earlier close is not the trading day before, or was scored by other rules. */
export const NOT_COMPARED = 'not compared';

type Compared = Pick<SignalRow, 'score' | 'scoreDelta' | 'scoredOn' | 'dailyComparison' | 'scanComparison'>;

/** A row's change in score, or null when a trading day is missing between its two scores or their rules differ, whether from daily prices or from two scans. */
export function comparedDelta(signal: Compared): number | null {
  const missed = signal.scoredOn === 'daily' ? signal.dailyComparison === null : signal.scanComparison?.skipped;
  return missed || rulesChanged(signal) ? null : signal.scoreDelta;
}

/** The same in words, for a row with no room to name the two days: "+3", "no change", "first scan" or "not compared". */
export function comparedText(signal: Compared): string {
  if (isKnown(signal.score) && isKnown(signal.scoreDelta) && comparedDelta(signal) === null) return NOT_COMPARED;
  return changeText(signal.scoreDelta, signal.score);
}

/** The score with its change, "score 72 +3" or "score 72, not compared", for a line of a list. */
export function comparedPhrase(signal: Compared): string {
  return comparedText(signal) === NOT_COMPARED ? `score ${scoreText(signal.score)}, ${NOT_COMPARED}` : scorePhrase(signal.score, signal.scoreDelta);
}

/** The change to copy from a scan row onto a holding or a watched name, marked when it was left out. */
export function changeFields(signal: Compared): { scoreDelta: number | null; changeLeftOut?: true } {
  const scoreDelta = comparedDelta(signal);
  return scoreDelta === null && isKnown(signal.score) && isKnown(signal.scoreDelta) ? { scoreDelta, changeLeftOut: true } : { scoreDelta };
}

/** The change of a watched name, in the same words as a scan row's. */
export function watchedChange(item: { signalScore: number | null; scoreDelta: number | null; changeLeftOut?: true }): string {
  return item.changeLeftOut && isKnown(item.signalScore) ? NOT_COMPARED : changeText(item.scoreDelta, item.signalScore);
}

/** The score of a watched name with its change, for a line of a list. */
export function watchedPhrase(item: Parameters<typeof watchedChange>[0]): string {
  return watchedChange(item) === NOT_COMPARED ? `score ${scoreText(item.signalScore)}, ${NOT_COMPARED}` : scorePhrase(item.signalScore, item.scoreDelta);
}
