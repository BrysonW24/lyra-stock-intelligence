/**
 * 31 Dec: Compare was seen to take about 50 seconds. A list asks the price source for eight names at a time, up to
 * eight seconds each, so a source that hangs costs 80 seconds for 80 names. The list now shares one limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { applyLiveSignals } from '@/lib/live-signals';

vi.mock('@/lib/retired-symbols', () => ({ isRetired: async () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: true }) }));

const NOW = new Date('2026-12-20T12:06:00Z'); // Sunday, after Friday's close
const FRIDAY_OPEN = Date.parse('2026-12-18T14:30:00Z') / 1000;

function chart() {
  const timestamp = Array.from({ length: 260 }, (_, i) => FRIDAY_OPEN - (259 - i) * 86_400);
  const close = timestamp.map((_, i) => 100 + 10 * Math.sin(i / 9) + i * 0.05);
  const quote = { close, high: close.map((c) => c + 1), low: close.map((c) => c - 1), volume: close.map(() => 1_000_000) };
  return { chart: { result: [{ timestamp, meta: { exchangeTimezoneName: 'America/New_York', currency: 'USD' }, indicators: { quote: [quote] } }] } };
}

/** `waitFor` says how long each name takes to answer, in milliseconds; null never answers. A read past its own time limit is refused, as a real one is. */
function source(waitFor: (name: number) => number | null) {
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => new Promise((resolve, reject) => {
    const wait = waitFor(Number(/NAME(\d+)/.exec(url)![1]));
    init.signal!.addEventListener('abort', () => reject(new Error('timed out')));
    if (wait === null) return;
    const reply = { ok: true, json: async () => chart(), headers: { get: () => NOW.toUTCString() } };
    setTimeout(() => resolve(reply), wait);
  })));
}

const list = (count: number) => Array.from({ length: count }, (_, i) => ({ ...demoDashboardData.signals[0]!, symbol: `NAME${i}`, sample: undefined }));

/** The rows, and how many seconds the page waited for them. */
async function read(...args: Parameters<typeof applyLiveSignals>) {
  const started = Date.now();
  const done = applyLiveSignals(...args).then((rows) => ({ rows, seconds: (Date.now() - started) / 1000 }));
  await vi.advanceTimersByTimeAsync(120_000);
  return done;
}

describe('a list of names shares one time limit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    // The real one runs on a clock that fake timers do not move.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const control = new AbortController();
      setTimeout(() => control.abort(), ms);
      return control.signal;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives the page back within 15 seconds when the source hangs on all 80, each with what it had', async () => {
    source(() => null);
    const stored = list(80);
    const { rows, seconds } = await read(stored, 'db');
    expect(seconds).toBeLessThanOrEqual(15);
    expect(rows).toEqual(stored);
  });

  it('marks every authored row a sample when the source hangs', async () => {
    source(() => null);
    const { rows } = await read(list(80), 'demo');
    expect(rows.every((row) => row.sample)).toBe(true);
  });

  it('still gives the names whose answers are kept, however late in the list they come', async () => {
    source((name) => (name < 40 ? null : 5));
    const { rows, seconds } = await read(list(80), 'demo');
    expect(seconds).toBeLessThanOrEqual(15);
    expect(rows.slice(0, 40).every((row) => row.sample)).toBe(true);
    expect(rows.slice(40).every((row) => !row.sample && row.scoredDay === '2026-12-18')).toBe(true);
  });

  it('leaves no name out when all 80 answer in a second each', async () => {
    source(() => 1_000);
    const { rows } = await read(list(80), 'demo');
    expect(rows.every((row) => !row.sample && row.scoredDay === '2026-12-18')).toBe(true);
  });

  it('reads the name whose own page asked first, though it is last in the list, and keeps the order', async () => {
    source((name) => (name === 79 ? 2_000 : null));
    const receive = vi.fn();
    const { rows } = await read(list(80), 'demo', { symbol: 'NAME79', receive });
    expect(rows.map((row) => row.symbol)).toEqual(list(80).map((row) => row.symbol));
    expect(rows[79]).toMatchObject({ scoredDay: '2026-12-18' });
    expect(rows[79]!.sample).toBeUndefined();
    expect(receive).toHaveBeenCalledOnce();
  });
});
