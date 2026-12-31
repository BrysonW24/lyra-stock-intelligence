import type { SignalRow } from '@/types/scanner';
import { adjacentSessions, exchangeOf } from '@/lib/market-calendar';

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
