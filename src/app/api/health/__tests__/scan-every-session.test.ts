/**
 * P18's acceptance test, for the hourly US scan: stale, empty, partial, duplicate and failed scans at every hourly bar of
 * 77 New York sessions, across both clock changes, Thanksgiving, Christmas and the days that end early. None may read as
 * current.
 *
 * The sessions are written out by hand, from the exchange's published hours, and not taken from src/lib/market-calendar.ts,
 * so a mistake in that calendar shows as a failure and not as agreement.
 */
import { describe, expect, it } from 'vitest';
import { assessScan, expectedScanBar } from '../scanner';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const iso = (at: number) => new Date(at).toISOString();

const STRETCHES = [
  { name: 'clocks forward on 8 March', from: '2026-02-23', to: '2026-03-27', shut: [] as string[], newClock: '2026-03-09', bell: { before: 14.5, after: 13.5 }, short: [] as string[] },
  {
    name: 'clocks back on 1 November, Thanksgiving and Christmas', from: '2026-10-19', to: '2026-12-31', shut: ['2026-11-26', '2026-12-25'],
    newClock: '2026-11-02', bell: { before: 13.5, after: 14.5 }, short: ['2026-11-27', '2026-12-24'],
  },
];

type Stretch = (typeof STRETCHES)[number];

/** Each weekday of a stretch: its hourly bars' opening times, none on a day the exchange was shut. */
function daysOf(stretch: Stretch): { day: string; bars: number[] }[] {
  const out: { day: string; bars: number[] }[] = [];
  for (let at = Date.parse(`${stretch.from}T00:00:00Z`); at <= Date.parse(`${stretch.to}T00:00:00Z`); at += 24 * HOUR) {
    const day = iso(at).slice(0, 10);
    if ([0, 6].includes(new Date(at).getUTCDay())) continue;
    const open = at + (day < stretch.newClock ? stretch.bell.before : stretch.bell.after) * HOUR;
    // Seven bars on a full day, the last of them half an hour long, and four on a day that ends at 1pm.
    const count = stretch.shut.includes(day) ? 0 : stretch.short.includes(day) ? 4 : 7;
    out.push({ day, bars: Array.from({ length: count }, (_, i) => open + i * HOUR) });
  }
  return out;
}

const NAMES = ['AMD', 'DELL', 'NVDA'];

const runAt = (finished: number, more: { status?: string; scanned?: string[]; failed?: string[]; held?: string[] } = {}) => {
  const scanned = more.scanned ?? NAMES;
  return {
    status: more.status ?? 'success', timeframe: '1h', started_at: iso(finished - 4 * MINUTE), finished_at: iso(finished),
    tickers_scanned: scanned.length, signals_created: scanned.length,
    payload: {
      symbols_scanned: scanned, symbols_failed: more.failed ?? [], symbols_not_scored: more.held ?? [],
      scan_coverage: { version: 1, universe: 'active_scan_tickers', listed_count: NAMES.length, scored_count: scanned.length, price_only_count: 0, price_only_symbols: [] as string[] },
    },
  };
};
const rowsAt = (bar: number, before: number) => NAMES.map((symbol) => ({
  symbol, country: 'US', scan_timeframe: '1h', stock_signals: [{ candle_time: iso(bar), signal_score: 50 }, { candle_time: iso(before), signal_score: 40 }],
}));

describe.each(STRETCHES)('$name', (stretch) => {
  const days = daysOf(stretch);
  const bars = days.flatMap(({ bars: own }) => own);
  /** Every bar with two before it. A scan finishes 25 minutes after the bar closes, as the live one does. */
  const each = bars.map((bar, i) => ({ bar, before: bars[i - 1]!, earlier: bars[i - 2]!, finished: bar + HOUR + 25 * MINUTE })).slice(2);

  it('holds at least 20 sessions', () => {
    expect(days.filter(({ bars: own }) => own.length).length).toBeGreaterThanOrEqual(20);
  });

  it('knows the minute each bar is due, and not a minute before', () => {
    for (const { bar, before } of each) {
      expect(iso(expectedScanBar(bar + HOUR)!)).toBe(iso(bar));
      expect(iso(expectedScanBar(bar + HOUR - 1)!), iso(bar)).toBe(iso(before));
    }
  });

  it('a whole scan of the newest bar is current, and so is one made on a night, a weekend or a holiday', () => {
    for (const { bar, before, finished } of each) {
      expect(assessScan(runAt(finished), rowsAt(bar, before), 3, finished + MINUTE), iso(bar)).toMatchObject({ status: 'current', barAt: iso(bar), expectedBarAt: iso(bar), verifiedScores: 3 });
      // Up to the minute the next bar is due, a fresh scan of the same bar is still the newest there is.
      const next = bars[bars.indexOf(bar) + 1];
      if (next) expect(assessScan(runAt(next + HOUR - 2 * MINUTE), rowsAt(bar, before), 3, next + HOUR - MINUTE).status, iso(bar)).toBe('current');
    }
  });

  it('STALE: old prices under a new scan, or a scan nobody has followed, are not current', () => {
    for (const { bar, before, earlier, finished } of each) {
      expect(assessScan(runAt(finished), rowsAt(before, earlier), 3, finished + MINUTE).status, iso(bar)).toBe('delayed');
      expect(assessScan(runAt(finished), rowsAt(bar, before), 3, finished + 2 * HOUR + MINUTE).status, iso(bar)).toBe('stale');
    }
  });

  it('EMPTY: no scan, no names and no saved scores are missing', () => {
    for (const { bar, before, finished } of each) {
      const now = finished + MINUTE;
      const none = rowsAt(bar, before).map((row) => ({ ...row, stock_signals: [] }));
      expect(assessScan(null, rowsAt(bar, before), 3, now).status, iso(bar)).toBe('missing');
      expect(assessScan(runAt(finished), [], 0, now).status, iso(bar)).toBe('missing');
      expect(assessScan(runAt(finished, { scanned: [] }), none, 3, now).status, iso(bar)).not.toBe('current');
      expect(assessScan(runAt(finished), none, 3, now).status, iso(bar)).not.toBe('current');
    }
  });

  it('PARTIAL: one name behind, held back, not read or not sent makes the scan partial', () => {
    for (const { bar, before, earlier, finished } of each) {
      const now = finished + MINUTE;
      const rows = rowsAt(bar, before);
      const oneBehind = [rowsAt(before, earlier)[0]!, ...rows.slice(1)];
      expect(assessScan(runAt(finished), oneBehind, 3, now), iso(bar)).toMatchObject({ status: 'partial', notUpToDate: 1, barAt: null });
      expect(assessScan(runAt(finished, { scanned: ['DELL', 'NVDA'], held: ['AMD'] }), rows, 3, now).status, iso(bar)).toBe('partial');
      expect(assessScan(runAt(finished, { scanned: ['DELL', 'NVDA'], failed: ['AMD'] }), rows, 3, now).status, iso(bar)).toBe('partial');
      expect(assessScan(runAt(finished), rows.slice(1), 3, now).status, iso(bar)).toBe('partial');
    }
  });

  it('DUPLICATE: a name or a bar given twice is refused', () => {
    for (const { bar, before, finished } of each) {
      const now = finished + MINUTE;
      const rows = rowsAt(bar, before);
      expect(assessScan(runAt(finished), [rows[0]!, rows[0]!, rows[2]!], 3, now).status, iso(bar)).toBe('invalid');
      expect(assessScan(runAt(finished, { scanned: ['AMD', 'AMD', 'NVDA'] }), rows, 3, now).status, iso(bar)).toBe('invalid');
      expect(assessScan(runAt(finished), rowsAt(bar, bar), 3, now).status, iso(bar)).toBe('invalid');
    }
  });

  it('FAILED: a scan that stopped is failed, whatever it saved', () => {
    for (const { bar, before, finished } of each) {
      expect(assessScan(runAt(finished, { status: 'failed' }), rowsAt(bar, before), 3, finished + MINUTE).status, iso(bar)).toBe('failed');
    }
  });
});
