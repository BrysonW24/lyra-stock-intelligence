// @vitest-environment jsdom
/**
 * Thirty sessions of Lyra's own stored scores, replayed through the list and the chart people see. The scans are as
 * they were: names level at the top, scans of 34 names out of 99, names that come and go.
 *
 * The places are checked against the scores by counting, never by calling the app's own sort a second time.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignalTable } from '@/components/SignalTable';
import { RadarList } from '@/components/radar/RadarList';
import { UpTheListBody } from '@/components/radar/UpTheList';
import { demoDashboardData } from '@/lib/demo-data';
import { CLOSES, COVER, MOVED, TOP, upTheList } from '@/lib/market/up-the-list';
import saved from '@/lib/market/__tests__/fixtures/radar-30-sessions.json';
import type { SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/use-company-tiers', () => ({ useCompanyTiers: () => ({ tiers: new Map(), usdPer: {} }) }));

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
});
afterEach(cleanup);

const { symbols, sessions } = saved as { symbols: string[]; sessions: Array<{ day: string; scores: Array<number | null> }> };
type Session = (typeof sessions)[number];
type Scored = { symbol: string; score: number };
const scoredIn = ({ scores }: Session): Scored[] => symbols.flatMap((symbol, i) => (scores[i] === null ? [] : [{ symbol, score: scores[i]! }]));

/** A name's place: one more than the names that beat it, or are level with it and earlier in the alphabet. */
const placeOf = (one: Scored, among: readonly Scored[]) =>
  1 + among.filter((other) => other.score > one.score || (other.score === one.score && other.symbol < one.symbol)).length;
const expected = (among: readonly Scored[]) => {
  const at: string[] = [];
  for (const one of among) at[placeOf(one, among) - 1] = one.symbol;
  return at;
};

const base = demoDashboardData.signals[0]!;
const rowsOf = (session: Session): SignalRow[] =>
  scoredIn(session).map(({ symbol, score }) => ({ ...base, symbol, companyName: symbol, score, scoreDelta: null, sample: false, scoredOn: undefined, lastUpdated: `${session.day}T21:00:00Z` }));
const listed = (container: HTMLElement) => [...container.querySelectorAll('li > button')].map((button) => button.querySelector('.truncate')!.textContent);

function radar(signals: SignalRow[]) {
  window.history.replaceState(null, '', '/radar');
  const { container } = render(<RadarList signals={signals} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} readAt={null} readToday={false} />);
  fireEvent.click(screen.getByRole('button', { name: `Show all ${signals.length}` }));
  const order = listed(container);
  cleanup();
  return order;
}

describe('the list, over 30 saved sessions', () => {
  it('covers level scores at the top, thin scans and changed names', () => {
    expect(sessions).toHaveLength(30);
    const sizes = sessions.map((session) => scoredIn(session).length);
    expect([Math.min(...sizes), Math.max(...sizes)]).toEqual([34, 99]);
    const levelAtTop = sessions.filter((session) => {
      const scores = scoredIn(session).map(({ score }) => score);
      return scores.filter((score) => score === Math.max(...scores)).length > 1;
    });
    expect(levelAtTop).toHaveLength(10);
  });

  it.each(sessions.map((session) => [session.day, session] as const))('puts every name in its place on %s, whichever way the scan listed them', (_day, session) => {
    const order = expected(scoredIn(session));
    expect(radar(rowsOf(session))).toEqual(order);
    expect(radar(rowsOf(session).reverse())).toEqual(order);
  }, 30_000);

  it('gives level scores A to Z, never by how far each rose', () => {
    // The four names level on 100 at the 29 Dec close. By rise they were PINS, ORCL, ABNB, SNAP.
    const rose: Record<string, number> = { PINS: 37, ORCL: 35, ABNB: 15, SNAP: 5 };
    const rows = rowsOf(sessions.find(({ day }) => day === '2026-12-29')!).map((row) => ({ ...row, scoreDelta: rose[row.symbol] ?? 0 }));
    expect(radar(rows).slice(0, 4)).toEqual(['ABNB', 'ORCL', 'PINS', 'SNAP']);
  });

  it('is the order of the signal table too', () => {
    for (const day of ['2026-12-01', '2026-12-29', '2026-12-30']) {
      const session = sessions.find((one) => one.day === day)!;
      const { container } = render(<SignalTable signals={rowsOf(session).reverse()} />);
      const table = [...container.querySelectorAll('tbody tr > td:first-child a')].map((link) => link.getAttribute('href')?.split('/').pop());
      cleanup();
      expect(table).toEqual(expected(scoredIn(session)));
    }
  }, 30_000);
});

describe('the top eight, over every five saved sessions in a row', () => {
  const windows = sessions.slice(CLOSES - 1).map((_, i) => sessions.slice(i, i + CLOSES));
  const historyOf = (window: Session[]) => {
    const seen = symbols.filter((_, i) => window.some(({ scores }) => scores[i] !== null));
    return seen.map((symbol) => ({
      symbol,
      days: window.flatMap(({ day, scores }) => {
        const score = scores[symbols.indexOf(symbol)] ?? null;
        return score === null ? [] : [{ day, score }];
      }),
    }));
  };

  it('is drawn only where enough of the names have all five scores', () => {
    const drawn = windows.filter((window) => upTheList(historyOf(window)));
    expect(windows).toHaveLength(26);
    expect(drawn.map((window) => [window[0]!.day, window.at(-1)!.day])).toEqual([['2026-12-22', '2026-12-29'], ['2026-12-23', '2026-12-30']]);
    for (const window of windows) {
      const history = historyOf(window);
      const whole = history.filter(({ days }) => days.length === CLOSES).length;
      expect(upTheList(history) !== null).toBe(whole >= COVER * history.length);
    }
  });

  it.each(windows.slice(-2).map((window) => [window.at(-1)!.day, window] as const))('reproduces every place, arrival and exit to %s from the saved scores', (_day, window) => {
    const history = historyOf(window);
    const list = upTheList(history)!;
    expect(upTheList([...history].reverse())).toEqual(list);

    // One set of names at all five closes, and every other name counted and said.
    const whole = history.filter(({ days }) => days.length === CLOSES);
    expect([list.ranked, list.of]).toEqual([whole.length, history.length]);
    expect(list.leftOut).toHaveLength(list.of - list.ranked);

    const eights = window.map((_, i) => expected(whole.map(({ symbol, days }) => ({ symbol, score: days[i]!.score }))).slice(0, TOP));
    for (const { symbol, places } of list.names) expect(places).toEqual(eights.map((eight) => eight.indexOf(symbol) + 1 || null));
    expect(new Set(list.names.map(({ symbol }) => symbol))).toEqual(new Set(eights.flat()));

    const [first, last] = [eights[0]!, eights.at(-1)!];
    const kind = (which: string) => list.changes.filter((one) => one.kind === which).map(({ symbol }) => symbol).sort();
    expect(kind('joined')).toEqual(last.filter((symbol) => !first.includes(symbol)).sort());
    expect(kind('left')).toEqual(first.filter((symbol) => !last.includes(symbol)).sort());
    expect(kind('moved')).toEqual(last.filter((symbol) => first.includes(symbol) && Math.abs(first.indexOf(symbol) - last.indexOf(symbol)) >= MOVED).sort());
    for (const { symbol, from, to } of list.changes) {
      const { days } = history.find((one) => one.symbol === symbol)!;
      expect([from, to]).toEqual([days[0]!.score, days.at(-1)!.score]);
    }

    // And the page says all of it.
    render(<UpTheListBody list={list} />);
    expect(screen.getByText(`Ranked ${list.ranked} of ${list.of} names, the same ones at every close.`)).toBeTruthy();
    for (const { symbol, from, to } of list.changes) expect(document.querySelector('[data-why-moved]')!.textContent).toContain(`${symbol} (${from} to ${to}`);
  });

  it('draws nothing from a first scan', () => {
    expect(upTheList(historyOf([sessions[0]!]))).toBeNull();
    render(<UpTheListBody list={null} />);
    expect(screen.getByText('It needs 8 in every 10.')).toBeTruthy();
  });
});
