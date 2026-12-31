/**
 * Radar's score from fixed price bars: the list's score and change against the chart's last two, over a holiday, with a
 * session missing, after a split, and with too few bars to score at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasComparableScore } from '@/components/radar/comparable-score';
import { applyLiveSignals, buildLiveSignal, buildScoreHistory } from '@/lib/live-signals';
import type { SignalRow } from '@/types/scanner';

const CHRISTMAS = '2026-12-25';
const NOW = Date.parse('2026-12-31T04:00:00Z');

/** Every weekday to `until` but Christmas, as the source stamps them: at the 9:30am New York open. */
function sessions(count: number, missing: string[], until: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${until}T00:00:00Z`); days.length < count; at -= 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && day !== CHRISTMAS && !missing.includes(day)) days.unshift(day);
  }
  return days;
}

/** `split` is what the source does to a year of bars once a split of that many for one has happened. */
function serve({ count = 250, missing = [], split = 1, until = '2026-12-30' }: { count?: number; missing?: string[]; split?: number; until?: string } = {}) {
  const days = sessions(count, missing, until);
  const close = days.map((_, i) => (100 + 12 * Math.sin(i / 7) + i * 0.04) / split);
  const payload = {
    chart: {
      result: [{
        timestamp: days.map((day) => Date.parse(`${day}T14:30:00Z`) / 1000),
        meta: { exchangeTimezoneName: 'America/New_York', currency: 'USD' },
        indicators: { quote: [{ close, high: close.map((price) => price * 1.01), low: close.map((price) => price * 0.99), volume: days.map((_, i) => (1_000_000 + 200_000 * Math.sin(i)) * split) }] },
      }],
    },
  };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => payload })));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The row as the list has it: its own name, with the daily read laid over it. */
const read = async () => ({ row: { symbol: 'NVDA', ...(await buildLiveSignal('NVDA'))! } as SignalRow, history: await buildScoreHistory('NVDA', 30, NOW) });

describe("Radar's score from fixed bars", () => {
  it('is the last score of the chart, and its change is the chart\'s last step to within a point', async () => {
    serve();
    const { row, history } = await read();
    const [before, last] = history.slice(-2);
    expect(row.scoredDay).toBe('2026-12-30');
    expect(last).toEqual({ day: '2026-12-30', score: row.score });
    // The row rounds the change once; the chart rounds each score. So they agree to a point.
    expect(Math.abs(row.scoreDelta! - (row.score! - before!.score))).toBeLessThanOrEqual(1);
    expect(hasComparableScore(row, false)).toBe(true);
  });

  it('steps over a market holiday as one session, not a gap', async () => {
    serve({ until: '2026-12-28' });
    const { row, history } = await read();
    expect(history.slice(-2).map(({ day }) => day)).toEqual(['2026-12-24', '2026-12-28']);
    expect(row.dailyComparison).toMatchObject({ from: '2026-12-24', to: '2026-12-28' });
    expect(hasComparableScore(row, false)).toBe(true);
  });

  it('calls no change comparable when the session before was not sent', async () => {
    serve({ missing: ['2026-12-29'] });
    const { row, history } = await read();
    expect(history.map(({ day }) => day)).not.toContain('2026-12-29');
    expect(row.dailyComparison).toBeNull();
    expect(hasComparableScore(row, false)).toBe(false);
  });

  it('gives every day the same score after a split the source has adjusted its bars for', async () => {
    serve();
    const whole = await read();
    serve({ split: 4 });
    const after = await read();
    expect(after.history).toEqual(whole.history);
    expect([after.row.score, after.row.scoreDelta, after.row.status]).toEqual([whole.row.score, whole.row.scoreDelta, whole.row.status]);
    expect(after.row.close! * 4).toBeCloseTo(whole.row.close!, 8);
  });

  it('gives a name with too few bars no daily score, and leaves the row it had as it was', async () => {
    serve({ count: 20 });
    expect(await buildLiveSignal('NVDA')).toBeNull();
    expect(await buildScoreHistory('NVDA', 30, NOW)).toEqual([]);
    const stored = { symbol: 'NVDA', score: null, scoreDelta: null } as SignalRow;
    expect(await applyLiveSignals([stored])).toEqual([stored]);
  });
});
