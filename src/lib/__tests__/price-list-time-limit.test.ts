/**
 * One limit on a whole list of prices (31 Dec): with eight names read at a time and eight seconds each, a price source
 * that hung held every page that shows the scan for over a minute.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { applyLiveSignals } from '@/lib/live-signals';

vi.mock('@/lib/retired-symbols', () => ({ isRetired: async () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));

const NOW = Date.parse('2026-12-20T12:06:00Z'); // Sunday, after Friday's close
const OPEN = Date.parse('2026-12-18T14:30:00Z') / 1000;

const timestamp = Array.from({ length: 260 }, (_, i) => OPEN - (259 - i) * 86_400);
const close = timestamp.map((_, i) => 100 + 10 * Math.sin(i / 9) + i * 0.05);
const chart = {
  chart: {
    result: [{
      timestamp,
      meta: { exchangeTimezoneName: 'America/New_York', currency: 'USD', currentTradingPeriod: { regular: { start: OPEN, end: OPEN + 6.5 * 3600 } } },
      indicators: { quote: [{ close, high: close.map((c) => c + 1), low: close.map((c) => c - 1), volume: close.map(() => 1_000_000) }] },
    }],
  },
};

const list = (count: number) => Array.from({ length: count }, (_, i) => ({ ...demoDashboardData.signals[0]!, symbol: `NAME${i}` }));
/** The names asked for, in order. */
let asked: string[] = [];

/** The price source: how long each name takes to answer, in milliseconds. */
function source(takes: (symbol: string) => number) {
  asked = [];
  vi.stubGlobal('fetch', vi.fn((url: string, { signal }: RequestInit) => {
    const symbol = /NAME\d+/.exec(url)![0];
    asked.push(symbol);
    return new Promise((resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new Error('timed out')));
      const ms = takes(symbol);
      if (Number.isFinite(ms)) setTimeout(() => resolve({ ok: true, json: async () => chart, headers: { get: () => new Date(NOW).toUTCString() } }), ms);
    });
  }));
}

/** Reads the list and says how long the page waited, in seconds. */
async function read(...args: Parameters<typeof applyLiveSignals>) {
  let seconds = Number.NaN;
  const reading = applyLiveSignals(...args).then((rows) => {
    seconds = (Date.now() - NOW) / 1000;
    return rows;
  });
  await vi.advanceTimersByTimeAsync(200_000);
  return { rows: await reading, seconds };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // The real one keeps its own clock, which fake timers cannot move.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), ms);
    return stop.signal;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('one time limit for a whole list of prices', () => {
  it('stops waiting on a source that hangs, and a scanned row keeps its last scan price', async () => {
    source(() => Infinity);
    const names = list(80);
    const { rows, seconds } = await read(names, 'db');
    expect(seconds).toBeLessThan(17);
    expect(rows).toEqual(names);
  });

  it('marks a sample row it could not read as a sample', async () => {
    source(() => Infinity);
    expect((await read(list(80), 'demo')).rows.every((row) => row.sample)).toBe(true);
  });

  it('still reads what is in the cache after the source has used up the time', async () => {
    // The first sixteen are not in the cache and hang. The rest are, and answer at once.
    source((symbol) => (Number(symbol.slice(4)) < 16 ? Infinity : 5));
    const { rows, seconds } = await read(list(80), 'demo');
    expect(seconds).toBeLessThan(17);
    expect(rows.slice(0, 16).every((row) => row.sample)).toBe(true);
    expect(rows.slice(16).every((row) => !row.sample && row.scoredDay === '2026-12-18')).toBe(true);
  });

  it('reads every name when the source takes a second each', async () => {
    source(() => 1_000);
    expect((await read(list(80), 'demo')).rows.every((row) => !row.sample)).toBe(true);
  });

  it('reads the name a page is about first, and keeps the list in its own order', async () => {
    source(() => 2_900);
    const names = list(80);
    const { rows } = await read(names, 'demo', { symbol: 'NAME79', receive: () => {} });
    expect(asked[0]).toBe('NAME79');
    expect(rows[79]!.sample).toBeUndefined();
    expect(rows[60]!.sample).toBe(true);
    expect(rows.map(({ symbol }) => symbol)).toEqual(names.map(({ symbol }) => symbol));
  });
});
