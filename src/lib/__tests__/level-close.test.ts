/**
 * The app's half of contracts/level-close-vectors.json (the scanner's is tests/test_level_close.py), and a finished day
 * that keeps its score: once saved, the source changing that day's volume does not move it.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveSession, buildLiveSignal, buildScoreHistory, buildStrongDays } from '@/lib/live-signals';
import { forgetSavedScoresForTests } from '@/lib/market/saved-scores';
import { settledPrice } from '@/lib/market/settled-price';
import { scoreChanges, whyNotSplit } from '@/lib/score-change';
import type { SignalRow } from '@/types/scanner';

vi.mock('@/lib/retired-symbols', () => ({ isRetired: async () => false }));
const db = vi.hoisted(() => ({ answers: [] as Array<{ data?: unknown; error?: unknown }>, asked: [] as Array<Record<string, unknown>>, on: true }));
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => db.on && {
    from: (table: string) => {
      const asked: Record<string, unknown> = { table };
      const query = {
        select: () => query, not: () => query, order: () => query,
        limit: () => query, gte: () => query,
        eq: (_column: string, symbol: string) => { asked.symbol = symbol; return query; },
        range: (from: number) => { asked.from = from; return query; },
        abortSignal: async () => {
          // The company names, which another check asks for, are not part of this.
          if (table !== 'radar_score_days') return { data: null, error: { code: 'x' } };
          db.asked.push(asked);
          return { data: null, error: null, ...(db.answers.length > 1 ? db.answers.shift() : db.answers[0]) };
        },
      };
      return query;
    },
  },
}));

type Bar = [number, number, number, number, number];
const VECTORS = JSON.parse(readFileSync(new URL('../../../contracts/level-close-vectors.json', import.meta.url), 'utf8')) as {
  clock: string; symbol: string; prices: Array<[number, number]>; last_closes: number[]; expect: { score: number; rsi_score: number }; stamps: number[]; bars: Bar[];
};
const { symbol, expect: wanted } = VECTORS;

/** The bars as the source's daily answer, with the newest close and volume as given. */
function source({ close = 197.14, volume = VECTORS.bars.at(-1)![4] } = {}) {
  const bars = VECTORS.bars.map((bar, at): Bar => (at === VECTORS.bars.length - 1 ? [bar[0], bar[1], bar[2], close, volume] : bar));
  const column = (k: number) => bars.map((bar) => bar[k]!);
  const body = { chart: { result: [{ timestamp: VECTORS.stamps, meta: { currency: 'USD', exchangeTimezoneName: 'America/New_York' }, indicators: { quote: [{ open: column(0), high: column(1), low: column(2), close: column(3), volume: column(4) }] } }] } };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: new Headers(), json: async () => body })));
}
const dayOf = (stamp: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(stamp * 1000));
const DAY = dayOf(VECTORS.stamps.at(-1)!);
const BEFORE = dayOf(VECTORS.stamps.at(-2)!);
const saved = (score: number, day = DAY) => ({ symbol, score, scored_day: day });
/** Volume that earns nothing, and volume that earns all fifteen points. */
const QUIET = 1;
const BUSY = 9_000_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(VECTORS.clock));
  forgetSavedScoresForTests();
  db.asked = [];
  db.answers = [{ data: [] }];
  db.on = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one close, sent with different far decimals', () => {
  it.each(VECTORS.prices)('%d is scored as %d', (sent, settled) => expect(settledPrice(sent)).toBe(settled));

  it.each(VECTORS.last_closes)('%d after 197.14 is not a rise', async (close) => {
    source({ close });
    const row = await buildLiveSignal(symbol);
    expect(row).toMatchObject({ score: wanted.score, rsiDelta: 0, savedScoreDiffers: false });
    // Only the score settles the price: what is shown, and the day's move, are as the source sent them.
    expect(row!.close).toBe(close);
    expect(row!.priceChange1d).toBeCloseTo((close / 197.14 - 1) * 100, 9);
    expect((await buildLiveSession(symbol))!.session.close).toBe(close);
    expect(row!.scoreBreakdown!.rsiScore).toBe(wanted.rsi_score);
  });

  it('still counts a cent as a rise', async () => {
    source({ close: 197.15 });
    expect((await buildLiveSignal(symbol))!.scoreBreakdown!.rsiScore).toBe(wanted.rsi_score + 10);
  });
});

describe('a finished day that was saved', () => {
  it('moves with its volume until it is saved, and not after', async () => {
    source({ volume: BUSY });
    const first = (await buildLiveSignal(symbol))!.score!;
    source({ volume: QUIET });
    expect((await buildLiveSignal(symbol))!.score).toBe(first - 15);

    forgetSavedScoresForTests();
    db.answers = [{ data: [saved(first)] }];
    const row = (await buildLiveSignal(symbol))!;
    expect(row).toMatchObject({ score: first, savedScoreDiffers: true });
    // Which part moved was not kept, so none is given.
    expect(Object.values(row.scoreBreakdown!)).toEqual([null, null, null, null, null]);
    expect(scoreChanges({ ...row, symbol } as SignalRow)).toBeNull();
    expect(whyNotSplit({ ...row, symbol } as SignalRow)).toMatch(/no longer matches its figures/);
  });

  it('keeps its parts while its figures still give the saved score', async () => {
    source();
    db.answers = [{ data: [saved(wanted.score)] }];
    const row = (await buildLiveSignal(symbol))!;
    expect(row).toMatchObject({ score: wanted.score, savedScoreDiffers: false });
    expect(Object.values(row.scoreBreakdown!).reduce((sum: number, part) => sum + part!, 0)).toBe(wanted.score);
    expect(scoreChanges({ ...row, symbol } as SignalRow)).not.toBeNull();
  });

  it('gives its status and its change from the saved scores', async () => {
    source();
    db.answers = [{ data: [saved(40, BEFORE), saved(90)] }];
    expect(await buildLiveSignal(symbol)).toMatchObject({ score: 90, scoreDelta: 50, status: 'strong_setup', previousStatus: 'no_signal' });
  });

  it('is the same on every screen that shows the day', async () => {
    source({ volume: QUIET });
    db.answers = [{ data: [saved(91)] }];
    const now = Date.now();
    expect((await buildScoreHistory(symbol, 14, now)).at(-1)).toEqual({ day: DAY, score: 91 });
    expect((await buildScoreHistory(symbol, 90, now)).at(-1)).toEqual({ day: DAY, score: 91 });
    expect((await buildStrongDays(symbol, 30, now)).at(-1)).toEqual({ day: DAY, strong: true });
    expect((await buildLiveSession(symbol, now))!.session).toMatchObject({ score: 91, status: 'strong_setup' });
  });

  it('is left out for the job that saves it, which asks what the figures give now', async () => {
    source();
    db.answers = [{ data: [saved(1)] }];
    expect((await buildLiveSignal(symbol, undefined, undefined, { worked: true }))!.score).toBe(wanted.score);
    expect(db.asked).toEqual([]);
  });

  it('keeps the first of two scores saved for one day', async () => {
    source();
    db.answers = [{ data: [saved(33), saved(44)] }];
    expect((await buildLiveSignal(symbol))!.score).toBe(33);
  });
});

describe('reading the saved scores', () => {
  it('asks once for a whole list, and once for a name asked about further back', async () => {
    source();
    await Promise.all(['AAA', 'BBB', symbol].map((name) => buildLiveSignal(name)));
    await buildScoreHistory(symbol, 14);
    await buildStrongDays(symbol, 30);
    expect(db.asked).toHaveLength(1);
    await buildScoreHistory(symbol, 98);
    expect(db.asked.slice(1)).toEqual([{ table: 'radar_score_days', symbol, from: 0 }]);
  });

  it('reads past the most one answer holds', async () => {
    source();
    db.answers = [{ data: Array.from({ length: 1000 }, (_, at) => ({ symbol: `N${at}`, score: 1, scored_day: DAY })) }, { data: [saved(77)] }];
    expect((await buildLiveSignal(symbol))!.score).toBe(77);
    expect(db.asked.map(({ from }) => from)).toEqual([0, 1000]);
  });

  it('works the score out when there is no database, or the read fails, and asks again within a minute', async () => {
    source();
    db.on = false;
    expect((await buildLiveSignal(symbol))!.score).toBe(wanted.score);
    db.on = true;
    forgetSavedScoresForTests();
    db.answers = [{ error: { code: 'PGRST205' } }];
    expect((await buildLiveSignal(symbol))!.score).toBe(wanted.score);
    vi.setSystemTime(Date.now() + 61_000);
    db.answers = [{ data: [saved(88)] }];
    expect((await buildLiveSignal(symbol))!.score).toBe(88);
    // A later failure keeps the last good answer.
    vi.setSystemTime(Date.now() + 11 * 60_000);
    db.answers = [{ error: { code: '57014' } }];
    expect((await buildLiveSignal(symbol))!.score).toBe(88);
  });
});
