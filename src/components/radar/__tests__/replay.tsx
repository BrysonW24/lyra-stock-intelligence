/**
 * Saved scores put back through Radar's own list. Every expected place is counted from the scores, never sorted: a
 * replay that used the app's sort to check the app's sort would prove nothing.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RadarList } from '@/components/radar/RadarList';
import { demoDashboardData } from '@/lib/demo-data';
import { statusFor } from '@/lib/live-signals';
import { CLOSES } from '@/lib/market/up-the-list';
import type { SignalRow } from '@/types/scanner';

export type Session = { day: string; scores: Array<number | null> };
export type Saved = { symbols: string[]; sessions: Session[] };
export type Scored = { symbol: string; score: number };

/** A name's place: one more than the names that beat it, or are level with it and earlier in the alphabet. */
const placeOf = (one: Scored, among: readonly Scored[]) =>
  1 + among.filter((other) => other.score > one.score || (other.score === one.score && other.symbol < one.symbol)).length;

export const expected = (among: readonly Scored[]): string[] => {
  const at: string[] = [];
  for (const one of among) at[placeOf(one, among) - 1] = one.symbol;
  return at;
};

export function replayOf(symbols: string[], sessions: Session[]) {
  const base = demoDashboardData.signals[0]!;
  const scoredIn = ({ scores }: Session): Scored[] => symbols.flatMap((symbol, i) => (scores[i] == null ? [] : [{ symbol, score: scores[i]! }]));
  const rowsOf = (session: Session, scoredOn?: SignalRow['scoredOn']): SignalRow[] => {
    const before = sessions[sessions.indexOf(session) - 1];
    return scoredIn(session).map(({ symbol, score }) => ({
      ...base,
      symbol,
      companyName: symbol,
      score,
      status: statusFor(score, before?.scores[symbols.indexOf(symbol)] ?? null),
      scoreDelta: null,
      sample: false,
      scoredOn,
      scoredDay: session.day,
      priceDay: session.day,
      priceFinal: true,
      lastUpdated: `${session.day}T21:00:00Z`,
    }));
  };
  const windows = sessions.slice(CLOSES - 1).map((_, i) => sessions.slice(i, i + CLOSES));
  const historyOf = (window: Session[]) =>
    symbols.filter((_, i) => window.some(({ scores }) => scores[i] != null)).map((symbol) => ({
      symbol,
      days: window.flatMap(({ day, scores }) => {
        const score = scores[symbols.indexOf(symbol)] ?? null;
        return score === null ? [] : [{ day, score }];
      }),
    }));
  return { scoredIn, rowsOf, windows, historyOf };
}

export const listed = (within: ParentNode = document) =>
  [...within.querySelectorAll('li > button')].map((button) => button.querySelector('.truncate')!.textContent!);

export const drawRadar = (signals: SignalRow[]) =>
  render(<RadarList signals={signals} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} readAt={null} readToday={false} />);

/** The whole list, in the order it is drawn. */
export function radar(signals: SignalRow[]): string[] {
  window.history.replaceState(null, '', '/radar');
  const { container } = drawRadar(signals);
  fireEvent.click(screen.getByRole('button', { name: `Show all ${signals.length}` }));
  const order = listed(container);
  cleanup();
  return order;
}
