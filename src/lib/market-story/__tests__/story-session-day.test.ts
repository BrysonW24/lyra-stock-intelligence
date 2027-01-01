/**
 * Which day's pulse leads Today in the market when the shared store holds an older read than the database.
 * 25 to 31 Dec 2026: the store took no writes, so the story led with 24 Dec's pulse under "Thu 31 Dec".
 * The read and its figures come through the real last-read and saved-facts; only the store and the database are stood in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LatestRead } from '@/lib/updates/last-read';
import type { SessionFacts } from '@/lib/updates/facts';

const store = vi.hoisted(() => ({ updatesAvailable: () => true, loadLatestRead: vi.fn(), loadFacts: vi.fn() }));
const database = vi.hoisted(() => ({ read: vi.fn(), facts: vi.fn() }));
vi.mock('@/lib/updates/store', () => store);
vi.mock('@/lib/updates/saved-read', async (original) => ({ ...(await original<object>()), loadLatestReadCopy: database.read }));
vi.mock('@/lib/updates/saved-facts', async (original) => {
  const real = await original<{ withSavedFigures: (latest: LatestRead | null, facts: (session: string) => Promise<SessionFacts | null>) => Promise<LatestRead | null> }>();
  return { ...real, withSavedFigures: (latest: LatestRead | null) => real.withSavedFigures(latest, database.facts) };
});

import { lastCompletedSession } from '@/lib/market-story/load';
import { readStoryPictures, storySession } from '@/lib/market-story/server-pictures';
import { forgetLastReadForTests } from '@/lib/updates/last-read';
import type { DashboardData } from '@/types/scanner';

/** 11:55am in Sydney on Fri 1 Jan 2027: Thursday's session has closed in New York. */
const NOW = new Date('2027-01-01T00:55:00Z');
const read = (session: string) => ({ kind: 'market_read', session, factsHash: session, publishedAt: `${session}T22:10:00Z`, figures: [], prose: null, proseNote: null, writer: null });
/** One name that rose or fell by 1% over the session. */
const facts = (session: string, before: string, close: number): SessionFacts => ({
  session, listed: 1, hash: session, computedAt: `${session}T21:40:00Z`,
  rows: [{
    symbol: 'NVDA', category: 'Semiconductors',
    stock_signals: [{ candle_time: `${session}T20:30:00Z`, signal_score: 50, signal_status: 'neutral', volume_ratio: 1 }],
    stock_candles: [{ candle_time: `${session}T20:30:00Z`, close }, { candle_time: `${before}T20:30:00Z`, close: 100 }],
  }],
}) as unknown as SessionFacts;
const CHRISTMAS_EVE = facts('2026-12-24', '2026-12-23', 101);
const NEW_YEARS_EVE = facts('2026-12-31', '2026-12-30', 99);

beforeEach(() => {
  forgetLastReadForTests();
  store.loadLatestRead.mockReset().mockResolvedValue(read('2026-12-24'));
  store.loadFacts.mockReset().mockResolvedValue(CHRISTMAS_EVE);
  database.read.mockReset().mockResolvedValue(read('2026-12-31'));
  database.facts.mockReset().mockResolvedValue(NEW_YEARS_EVE);
});

describe('the store is a week behind the database', () => {
  it("leads with the database's newer session and its own figures", async () => {
    const pictures = await readStoryPictures({ mode: 'supabase', signals: [], portfolio: [], watchlist: [] } as unknown as DashboardData, null, NOW);
    expect(pictures.session).toMatchObject({ day: '2026-12-31', up: 0, down: 1 });
  });

  it('leaves the pulse out when the database cannot say whether there is a newer one', async () => {
    database.read.mockResolvedValue('unreadable');
    expect(await storySession('supabase', undefined, NOW)).toBeNull();
  });

  it('keeps the older session, with its own day, when the database has nothing newer', async () => {
    database.read.mockResolvedValue(read('2026-12-24'));
    expect(await storySession('supabase', undefined, NOW)).toMatchObject({ day: '2026-12-24', up: 1, down: 0 });
  });
});

it('asks the database nothing when the store has the last completed session', async () => {
  store.loadLatestRead.mockResolvedValue(read('2026-12-31'));
  store.loadFacts.mockResolvedValue(NEW_YEARS_EVE);
  expect(await storySession('supabase', undefined, NOW)).toMatchObject({ day: '2026-12-31', down: 1 });
  expect(database.read).not.toHaveBeenCalled();
});

describe('the last completed session', () => {
  it.each([
    ['after the close', '2026-12-31T21:30:00Z', '2026-12-31'],
    ['while the session runs', '2026-12-31T16:00:00Z', '2026-12-30'],
    ['before the open', '2026-12-31T13:00:00Z', '2026-12-30'],
    ['on a holiday', '2027-01-01T16:00:00Z', '2026-12-31'],
    ['at a weekend', '2027-01-03T16:00:00Z', '2026-12-31'],
    ['after an early close', '2026-12-24T18:30:00Z', '2026-12-24'],
  ])('%s', (_when, at, day) => {
    expect(lastCompletedSession(new Date(at))).toBe(day);
  });
});
