/** What the stock page and Ask read before the sums: the fall that has happened, and whether there is anything to check against. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyPriceSeries } from '@/lib/live-signals';
import type { DashboardData, SignalRow } from '@/types/scanner';

const at = vi.hoisted(() => ({ saved: {} as unknown, money: null as unknown, history: {} as Record<string, unknown>, prices: null as unknown }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => at.saved }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => at.money }));
vi.mock('@/lib/goal-pictures-read', () => ({ readFallLimit: async () => ({ state: 'set', pct: 20 }) }));
vi.mock('@/lib/signal-history', () => ({ readSignalHistory: async () => at.history }));
vi.mock('@/lib/data', () => ({ getDashboardData: async ({ receive }: { receive: (series: unknown) => void }) => { receive(at.prices); return {}; } }));

import { demoDashboardData } from '@/lib/demo-data';
import { pastFall, readGoalFor } from '@/lib/goal-size-read';

const counted = { state: 'counted' as const, measured: 212, rose: 120, median: 1, mean: 1, newest: null };
/** 100 to 70, then back to 90: a fall of 30%. */
const prices = { symbol: 'VRT', points: [['2026-03-02', 80], ['2026-05-04', 100], ['2026-08-10', 70], ['2026-12-21', 90]].map(([date, value]) => ({ date, value })) } as unknown as DailyPriceSeries;
const row = { ...demoDashboardData.signals[0]!, symbol: 'VRT', status: 'strong_setup', sample: false } as SignalRow;
const data = (over: Partial<DashboardData> = {}) => ({ ...demoDashboardData, mode: 'supabase', unavailable: false, portfolio: [], watchlist: [], signals: [row], ...over }) as DashboardData;

beforeEach(() => {
  at.saved = { state: 'saved', goal: { kind: 'amount', targetValue: 101_100, targetDate: '2027-12-25', startAmount: 77_100, startDate: '2025-12-25', monthlyAddition: 1_000, additionDay: 25, currency: 'AUD' } };
  at.money = { baseCurrency: 'AUD', cashAvailable: 5_000, maxPositionSizePct: 15 };
  at.history = { strong_setup: { ...counted, worst: -21.4 } };
  at.prices = prices;
});

describe('the fall that is tried', () => {
  it('is the worst of past setups like it, else its own biggest in the year, with its days', () => {
    expect(pastFall({ ...counted, worst: -21.4 }, prices)).toEqual({ pct: 21, source: 'The worst of 212 setups like it, over 20 trading days.' });
    expect(pastFall({ state: 'unread' }, prices)).toEqual({ pct: 30, source: 'Its own fall from 4 May to 10 Aug.' });
    // A count kept before the worst was kept with it.
    expect(pastFall(counted, prices)?.pct).toBe(30);
  });

  it('is none where nothing was read, never a made-up one', () => {
    expect(pastFall(undefined, null)).toBeNull();
    expect(pastFall({ ...counted, worst: 0.4 }, null)).toBeNull();
  });
});

describe("Ask's read for one name", () => {
  it('checks it against the saved goal, their cash and both limits', async () => {
    expect(await readGoalFor('VRT', data())).toMatchObject({ symbol: 'VRT', cash: 5_000, limit: { pct: 15, own: true }, fall: { pct: 21, limitPct: 20 } });
  });

  it('is nothing with no goal, on the sample, or for a name with no real row', async () => {
    at.saved = { state: 'none' };
    expect(await readGoalFor('VRT', data())).toBeNull();
    at.saved = { state: 'signed_out' };
    expect(await readGoalFor('VRT', data())).toBeNull();
    expect(await readGoalFor('VRT', data({ mode: 'demo' }))).toBeNull();
    expect(await readGoalFor('ZZZ', data())).toBeNull();
  });

  it('says unread for a goal or money that could not be read, never no goal', async () => {
    at.money = { unread: true };
    expect(await readGoalFor('VRT', data())).toBe('unread');
    at.saved = { state: 'unread' };
    expect(await readGoalFor('VRT', data())).toBe('unread');
  });
});
