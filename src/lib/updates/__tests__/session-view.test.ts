import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SessionRow } from '@/lib/updates/facts';
import { demoDashboardData } from '@/lib/demo-data';
import { sessionView, stillListed } from '@/lib/updates/session-view';

/** The same file tests/test_session_view_counts.py gives the worker: one odd row of each kind. */
const { rows, expected } = JSON.parse(readFileSync('tests/fixtures/session_view_rows.json', 'utf8')) as {
  rows: SessionRow[];
  expected: { names: number; up: number; down: number; flat: number; middle: number; strong: string[]; new: string[]; left: string[]; rises: string[]; falls: string[]; groups: [string, number][] };
};
const symbols = (names: Array<{ symbol: string }>) => names.map((name) => name.symbol);

describe('the figures Updates draws as rows', () => {
  it('counts the published read by the worker rules', () => {
    const view = sessionView({ rows }, 'worker');
    expect([view.names, view.up, view.down, view.flat]).toEqual([expected.names, expected.up, expected.down, expected.flat]);
    expect(view.middle).toBeCloseTo(expected.middle, 2);
    expect(symbols(view.strong)).toEqual(expected.strong);
    expect(symbols(view.strong.filter((name) => name.isNew))).toEqual(expected.new);
    expect(symbols(view.left)).toEqual(expected.left);
    expect(symbols(view.rises)).toEqual(expected.rises);
    expect(symbols(view.falls)).toEqual(expected.falls);
    expect(view.groups.map((group) => [group.name, Math.round(group.mean * 100) / 100])).toEqual(expected.groups);
  });

  it('counts Solo by its own read, with no move on a previous close of zero or none', () => {
    const view = sessionView({ rows }, 'solo');
    expect(view.names).toBe(rows.length);
    expect(symbols([...view.rises, ...view.falls])).not.toContain('ZERO');
    expect(symbols([...view.rises, ...view.falls])).not.toContain('NONE');
    // Strong the session before goes by status for Solo, so CCC (76, on watch) did not leave.
    expect(symbols(view.left)).toEqual(['DDD']);
  });

  it('carries how many names are listed, read or not', () => {
    expect(sessionView({ rows, listed: 99 }, 'worker').listed).toBe(99);
    expect(sessionView({ rows }, 'worker').listed).toBeUndefined();
  });

  it('does not count a company that left the list after the facts were saved as one it could not read', () => {
    const on = demoDashboardData.tickers.filter((ticker) => ticker.isActive !== false).map((ticker) => ({ ...rows[0]!, symbol: ticker.symbol }));
    // Every name on today's list was read, and the one more that was listed has left.
    expect(stillListed({ rows: on, listed: on.length + 1 }).listed).toBe(on.length);
    // One still on the list was not read: that one is still said.
    expect(stillListed({ rows: on.slice(1), listed: on.length + 1 }).listed).toBe(on.length);
    // One that was read and has left since was read all the same, and so was not the one missed.
    expect(stillListed({ rows: [...on.slice(1), { ...rows[0]!, symbol: 'GONE' }], listed: on.length + 1 }).listed).toBe(on.length + 1);
    // A list that has grown since says nothing about that day.
    expect(stillListed({ rows: on.slice(2), listed: on.length - 1 }).listed).toBe(on.length - 1);
  });

  it('does not turn missing or non-comparable closes into market breadth', () => {
    const complete = rows[0]!;
    const missing = { ...complete, symbol: 'MISSING', stock_candles: [] };
    const stale = { ...complete, symbol: 'STALE', stock_candles: [{ candle_time: '2026-12-09T21:00:00.000Z', close: 90 }] };
    const view = sessionView({ rows: [complete, missing, stale] }, 'worker');
    expect(view.names).toBe(3);
    expect([view.up, view.down, view.flat]).toEqual([1, 0, 0]);
    expect(view.middle).toBeCloseTo(10, 10);
    const firstScan = sessionView({ rows: [{ ...complete, stock_candles: complete.stock_candles.slice(0, 1) }] }, 'worker');
    expect([firstScan.up, firstScan.down, firstScan.flat, firstScan.middle]).toEqual([0, 0, 0, null]);
  });
});
