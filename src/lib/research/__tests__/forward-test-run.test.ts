/** The saved days, the kept prices and the final values, joined and tested as the monthly job does it. */
import { describe, expect, it } from 'vitest';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { tradingDayAfter } from '@/lib/trading/pretend-trades';
import { RULES_VERSION } from '../factor-day';
import { runForwardTest } from '../forward-test-run';
import { predictionSnapshot } from '../prediction-snapshot';

type Row = Record<string, unknown>;
const NAMES = Array.from({ length: 30 }, (_, i) => `C${String(i).padStart(2, '0')}`);
const after = (day: string, sessions: number) => tradingDayAfter(day, sessions, 'US')!;

/** A database holding `tables`. A table left out does not answer. Pages are cut as the real one cuts them. */
function store(tables: Record<string, Row[]>) {
  const asked: string[] = [];
  const db: SupabaseLike = {
    from: (table: string) => {
      asked.push(table);
      const query = {
        select: () => query,
        order: () => query,
        range: async (from: number, to: number) => (tables[table] ? { data: tables[table].slice(from, to + 1), error: null } : { data: null, error: { code: '42P01' } }),
      };
      return query;
    },
  };
  return { db, asked };
}

/** `periods` recovery periods laid end to end: the best six companies move by `top` in each, the others and the fund by nothing. */
function history(periods: number, top: number) {
  const days: Row[] = [];
  const closes: Row[] = [];
  let day = '2026-01-05';
  for (let i = 0; i < periods; i += 1) {
    const start = after(day, 1);
    const end = after(start, 20);
    for (const [place, symbol] of NAMES.entries()) {
      const factor_values = Array(9).fill(1 - place / 20);
      days.push({ day, symbol, revision: 0, factor_values,
        figures: { __predictions: predictionSnapshot(symbol, factor_values) },
        rules_version: RULES_VERSION, saved_at: `${day}T22:30:00Z` });
      closes.push({ symbol, day: start, close: 100 }, { symbol, day: end, close: place < 6 ? 100 + top + (i % 2) / 2 : 100 });
    }
    closes.push({ symbol: 'QQQ', day: start, close: 100 }, { symbol: 'QQQ', day: end, close: 100 });
    day = end;
  }
  // The day one period ends is the day before the next begins, so no close is written twice.
  return { ranking_factor_days: days, price_closes: closes, share_events: [] as Row[], price_read_to: [{ exchange: 'US', day: '2099-01-01' }, { exchange: 'ASX', day: '2099-01-01' }] as Row[] };
}

describe('runForwardTest', () => {
  it('reads nothing while switched off', async () => {
    const { db, asked } = store(history(1, 5));
    expect(await runForwardTest({ db, on: false })).toEqual({ status: 'off' });
    expect(asked).toEqual([]);
  });

  it('says no day has been saved yet, before it looks at a price', async () => {
    const { db, asked } = store({ ranking_factor_days: [] });
    expect(await runForwardTest({ db, on: true })).toEqual({ status: 'none-saved' });
    expect(asked).toEqual(['ranking_factor_days']);
  });

  it('refuses a historical day with no frozen prediction before reading future prices', async () => {
    const all = history(1, 5);
    const bad = all.ranking_factor_days.map((row, i) => i === 0 ? { ...row, figures: {} } : row);
    const { db, asked } = store({ ...all, ranking_factor_days: bad });
    expect(await runForwardTest({ db, on: true })).toEqual({ status: 'not-read', detail: 'frozen predictions' });
    expect(asked).toEqual(['ranking_factor_days']);
  });

  it('gives no verdict when a store did not answer, and names it', async () => {
    const all = history(1, 5);
    expect(await runForwardTest({ db: null, on: true })).toEqual({ status: 'no-database' });
    for (const [table, detail] of [['ranking_factor_days', 'saved days'], ['price_read_to', 'price dates'], ['price_closes', 'closes'], ['share_events', 'splits']] as const) {
      const { [table]: _gone, ...rest } = all;
      expect(await runForwardTest({ db: store(rest).db, on: true })).toEqual({ status: 'not-read', detail });
    }
  });

  it('says so when days are saved and an exchange has no prices', async () => {
    const all = history(1, 5);
    expect(await runForwardTest({ db: store({ ...all, price_read_to: [all.price_read_to[0]!] }).db, on: true })).toEqual({ status: 'no-prices', detail: 'ASX' });
  });

  it('counts the periods that are over, on every horizon', async () => {
    const answer = await runForwardTest({ db: store(history(2, 5)).db, on: true });
    if (answer.status !== 'read') throw new Error(answer.status);
    expect(answer.rules).toBe(RULES_VERSION);
    expect(answer.readings.map((one) => one.horizon)).toEqual(['recovery', 'six-month', 'three-year']);
    expect(answer.readings[0]).toMatchObject({ verdict: 'too early', from: '2026-01-05', periods: 2, firstReadingAt: 6, readAt: null });
  });

  it('says how many corrections it read and how many came too late', async () => {
    const all = history(1, 5);
    const again = (symbol: string, saved_at: string): Row => ({ ...all.ranking_factor_days.find((row) => row.symbol === symbol)!, revision: 1, saved_at });
    const days = [...all.ranking_factor_days, again('C00', '2026-01-05T23:30:00Z'), again('C01', '2026-02-20T12:00:00Z')];
    const answer = await runForwardTest({ db: store({ ...all, ranking_factor_days: days }).db, on: true });
    expect(answer).toMatchObject({ status: 'read', corrections: { used: 1, leftOut: 1 } });
  });

  it('prints the challenger beside each reading, and counts none of the days from before its rule was written', async () => {
    const answer = await runForwardTest({ db: store(history(2, 5)).db, on: true });
    if (answer.status !== 'read') throw new Error(answer.status);
    for (const reading of answer.readings) {
      expect(reading.challenger).toEqual({ name: 'even-1', verdict: 'too early', from: null, periods: 0, readAt: null });
    }
  });

  it('reads a ranking that lost six times running as behind', async () => {
    const answer = await runForwardTest({ db: store(history(6, -5)).db, on: true });
    if (answer.status !== 'read') throw new Error(answer.status);
    expect(answer.readings[0]).toMatchObject({ verdict: 'behind', periods: 6, readAt: 6 });
  });
});
