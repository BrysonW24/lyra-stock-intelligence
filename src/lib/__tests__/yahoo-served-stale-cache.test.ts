/**
 * Walk fault 8 (20 Dec): Solo's Updates showed Thursday 17 Dec's figures on a Sunday while the ticker page and the
 * radar showed Friday's close. Next serves an expired cache entry once while it refreshes behind it, so the first
 * reader after a quiet stretch got Thursday's bars. A price answer older than its own cache is asked for again.
 *
 * 31 Dec: Solo's Home still gave its first reader the 24 Dec close, because only Updates asked again. Every reader now
 * does, but only when a session has finished since the answer was read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { applyLiveSignals, buildLiveSession, buildLiveSignal, buildScoreHistory, newYorkDay, recentCloses } from '@/lib/live-signals';

vi.mock('@/lib/retired-symbols', () => ({ isRetired: async () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('@/lib/ratelimit', () => ({ rateLimitShared: async () => ({ allowed: true }) }));

const NOW = new Date('2026-12-20T12:06:00Z'); // Sunday, after Friday's close
const OPEN = { thursday: Date.parse('2026-12-17T14:30:00Z') / 1000, friday: Date.parse('2026-12-18T14:30:00Z') / 1000 };

function chart(lastOpen: number) {
  const timestamp: number[] = [];
  for (let i = 259; i >= 0; i--) timestamp.push(lastOpen - i * 86_400);
  const close = timestamp.map((_, i) => 100 + 10 * Math.sin(i / 9) + i * 0.05);
  return {
    chart: {
      result: [
        {
          timestamp,
          meta: {
            exchangeTimezoneName: 'America/New_York',
            currentTradingPeriod: { regular: { start: lastOpen, end: lastOpen + 6.5 * 3600 } },
            regularMarketPrice: close[close.length - 1],
            regularMarketTime: lastOpen + 6.5 * 3600,
          },
          indicators: { quote: [{ close, high: close.map((c) => c + 1), low: close.map((c) => c - 1), volume: close.map(() => 1_000_000) }] },
        },
      ],
    },
  };
}

type Answer = { payload: unknown; date: string | null; ok?: boolean };
const answer = (payload: unknown, date: string | null, ok = true): Answer => ({ payload, date, ok });

/** The first call (cache allowed) gets `cached`; a call that bypasses the cache gets `network`. */
function stub(cached: Answer, network: Answer) {
  const calls: Array<RequestInit & { next?: unknown }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit & { next?: unknown }) => {
      calls.push(init);
      const { payload, date, ok } = init.cache === 'no-store' ? network : cached;
      return { ok: ok ?? true, json: async () => payload, headers: { get: (name: string) => (name.toLowerCase() === 'date' ? date : null) } };
    }),
  );
  return calls;
}

const sessionDay = async () => {
  const live = await buildLiveSession('AAPL', NOW.getTime());
  return live ? newYorkDay(Date.parse(live.session.time) / 1000) : null;
};

describe('a price answer older than its own cache is not read', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks again past the cache when the cached answer is days old, so a Sunday reads Friday', async () => {
    const calls = stub(answer(chart(OPEN.thursday), 'Thu, 17 Dec 2026 22:30:00 GMT'), answer(chart(OPEN.friday), 'Sun, 20 Dec 2026 12:06:00 GMT'));
    expect(await sessionDay()).toBe('2026-12-18');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.next).toEqual({ revalidate: 600 });
    expect(calls[1]?.cache).toBe('no-store');
  });

  it('gives the first reader the right day everywhere: the score, its history and the 30-day line', async () => {
    const calls = stub(answer(chart(OPEN.thursday), 'Thu, 17 Dec 2026 20:30:00 GMT'), answer(chart(OPEN.friday), 'Sun, 20 Dec 2026 12:06:00 GMT'));
    expect((await buildLiveSignal('AAPL'))?.scoredDay).toBe('2026-12-18');
    expect((await buildScoreHistory('AAPL')).at(-1)?.day).toBe('2026-12-18');
    expect((await recentCloses('AAPL'))?.at(-1)?.day).toBe('2026-12-18');
    expect(calls.map(({ cache }) => cache)).toEqual([undefined, 'no-store', undefined, 'no-store', undefined, 'no-store']);
  });

  it.each([
    ['a weekend after the close was read', 'AAPL', '2026-12-20T12:06:00Z', '2026-12-18T21:30:00Z', 1],
    ['a holiday, with no session in between', 'AAPL', '2026-12-25T22:00:00Z', '2026-12-24T18:30:00Z', 1],
    ['a session still open', 'AAPL', '2026-12-21T19:00:00Z', '2026-12-18T21:30:00Z', 1],
    ['a close that has not settled', 'AAPL', '2026-12-21T21:09:00Z', '2026-12-18T21:30:00Z', 1],
    ['a close that has settled', 'AAPL', '2026-12-21T21:10:00Z', '2026-12-18T21:30:00Z', 2],
    ['an answer read while that session was open', 'AAPL', '2026-12-21T21:30:00Z', '2026-12-21T16:00:00Z', 2],
    ['an early close, 1pm New York', 'AAPL', '2026-12-24T18:15:00Z', '2026-12-24T16:00:00Z', 2],
    ['a Sydney session not finished yet', 'BHP.AX', '2026-12-21T05:20:00Z', '2026-12-18T06:00:00Z', 1],
    ['a finished Sydney session', 'BHP.AX', '2026-12-21T05:31:00Z', '2026-12-18T06:00:00Z', 2],
  ])('asks for a name again only when a session has finished since: %s', async (_case, symbol, now, readAt, asked) => {
    vi.setSystemTime(new Date(now));
    const calls = stub(answer(chart(OPEN.thursday), new Date(readAt).toUTCString()), answer(chart(OPEN.friday), new Date(now).toUTCString()));
    expect(await buildLiveSignal(symbol)).not.toBeNull();
    expect(calls).toHaveLength(asked);
    expect(calls[0]?.next).toEqual({ revalidate: 600 });
  });

  /** Read once Thursday's close had settled, so Thursday is a finished day in it. */
  const AFTER_THURSDAY = 'Thu, 17 Dec 2026 22:30:00 GMT';
  const list = (count: number) => Array.from({ length: count }, (_, i) => ({ ...demoDashboardData.signals[0]!, symbol: `NAME${i}` }));

  it('stops asking again when the source is down, and every name keeps its old figures', async () => {
    const calls = stub(answer(chart(OPEN.thursday), AFTER_THURSDAY), answer(null, null, false));
    const rows = await applyLiveSignals(list(40), 'demo');
    expect(rows.every((row) => row.scoredDay === '2026-12-17' && !row.sample)).toBe(true);
    // The eight already being read may each ask; nobody after them does.
    expect(calls.filter(({ cache }) => cache === 'no-store').length).toBeLessThanOrEqual(8);
  });

  it('stops asking again when the source answers slowly, so a long list never waits on every name', async () => {
    const calls = stub(answer(chart(OPEN.thursday), AFTER_THURSDAY), answer(chart(OPEN.friday), 'Sun, 20 Dec 2026 12:06:00 GMT'));
    const quick = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      // Each second ask is answered, three seconds later.
      if (init.cache === 'no-store') vi.setSystemTime(Date.now() + 3_000);
      return quick(url, init);
    }));
    const rows = await applyLiveSignals(list(40), 'demo');
    expect(rows.every((row) => !row.sample && ['2026-12-17', '2026-12-18'].includes(row.scoredDay ?? ''))).toBe(true);
    const again = calls.filter(({ cache }) => cache === 'no-store').length;
    expect(again).toBeGreaterThan(0);
    expect(again).toBeLessThanOrEqual(8);
  });

  it('puts a whole list on the right day', async () => {
    stub(answer(chart(OPEN.thursday), AFTER_THURSDAY), answer(chart(OPEN.friday), 'Sun, 20 Dec 2026 12:06:00 GMT'));
    expect((await applyLiveSignals(list(40), 'demo')).every((row) => row.scoredDay === '2026-12-18')).toBe(true);
  });

  it('keeps the cache for an answer inside it: one call, no second', async () => {
    const calls = stub(answer(chart(OPEN.friday), 'Sun, 20 Dec 2026 12:01:00 GMT'), answer(chart(OPEN.thursday), 'Thu, 17 Dec 2026 22:30:00 GMT'));
    expect(await sessionDay()).toBe('2026-12-18');
    expect(calls).toHaveLength(1);
  });

  it('does not second-guess an answer that carries no date', async () => {
    const calls = stub(answer(chart(OPEN.friday), null), answer(chart(OPEN.thursday), null));
    expect(await sessionDay()).toBe('2026-12-18');
    expect(calls).toHaveLength(1);
  });

  it('stands on the old answer when the second ask fails, rather than losing the name', async () => {
    const calls = stub(answer(chart(OPEN.thursday), 'Thu, 17 Dec 2026 22:30:00 GMT'), answer(null, null, false));
    expect(await sessionDay()).toBe('2026-12-17');
    expect(calls).toHaveLength(2);
  });
});
