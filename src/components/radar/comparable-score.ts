import { adjacentSessions, exchangeOf } from '@/lib/market-calendar';
import { isKnown } from '@/lib/score-words';
import type { SignalRow } from '@/types/scanner';

function isDate(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** A daily delta can span a missing session. Only compare it when the pair belongs to this close and listing. */
export function hasComparableScore(signal: SignalRow, solo: boolean): boolean {
  if (signal.sample || !isKnown(signal.score) || !isKnown(signal.scoreDelta)) return false;
  if (!solo && signal.scoredOn !== 'daily') return true;
  const pair = signal.dailyComparison;
  return !!pair && pair.symbol === signal.symbol && pair.to === signal.scoredDay &&
    isDate(pair.from) && isDate(pair.to) && adjacentSessions(pair.from, pair.to, exchangeOf(signal.symbol));
}
