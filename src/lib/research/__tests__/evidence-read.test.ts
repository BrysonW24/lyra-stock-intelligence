import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StoredFactors } from '../factors';

const mocks = vi.hoisted(() => ({ kept: new Map<string, unknown>(), stored: vi.fn(), client: vi.fn() }));
// Keeps what is returned and nothing that throws, as the real one does.
vi.mock('next/cache', () => ({
  unstable_cache: (work: () => Promise<unknown>, parts: string[]) => async () => {
    const key = parts.join();
    if (!mocks.kept.has(key)) mocks.kept.set(key, await work());
    return mocks.kept.get(key);
  },
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabasePublicClient: mocks.client }));
vi.mock('../factors', async (original) => ({ ...(await original<object>()), readStoredFactors: mocks.stored }));
import { forgetEvidenceForTests, readEvidence } from '../evidence-read';

const NOW = new Date('2026-12-30T22:30:00Z');
const SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F'];
const WHOLE: StoredFactors = {
  symbols: SYMBOLS,
  scores: SYMBOLS.map((symbol, i) => ({ symbol, candle_time: '2026-12-30T20:30:00Z', final_score: i })),
  company: [], funds: [], insiders: [], research: [], sessions: new Map(), news: [], industries: [], closes: [],
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  mocks.kept.clear();
  mocks.stored.mockReset();
  mocks.client.mockReturnValue({});
  forgetEvidenceForTests();
});
afterEach(() => void vi.useRealTimers());

it('reads the store once for every company and every reader', async () => {
  mocks.stored.mockResolvedValue(WHOLE);
  const both = await Promise.all([readEvidence('F'), readEvidence('A')]);
  expect(both[0]).toMatchObject({ symbol: 'F', horizons: { recovery: { points: 55, place: { at: 1, of: 6 } } } });
  expect(both[1]).toMatchObject({ symbol: 'A', horizons: { recovery: { place: { at: 6, of: 6 } } } });
  await readEvidence('B');
  expect(mocks.stored).toHaveBeenCalledTimes(1);
  expect(await readEvidence('ZZZ')).toBeNull();
});

it('shows a part read without keeping it, and asks again after a rest', async () => {
  mocks.stored.mockResolvedValue({ ...WHOLE, news: null });
  const part = await readEvidence('F');
  expect(part).toMatchObject({ horizons: { recovery: { points: 55 } } });
  expect(mocks.kept.size).toBe(0);
  await readEvidence('A');
  expect(mocks.stored).toHaveBeenCalledTimes(1);
  vi.setSystemTime(NOW.getTime() + 16_000);
  mocks.stored.mockResolvedValue(WHOLE);
  await readEvidence('F');
  expect(mocks.stored).toHaveBeenCalledTimes(2);
  expect(mocks.kept.size).toBe(1);
});

it('is unread when the store does not answer, when there is no store, and when no part loaded', async () => {
  mocks.stored.mockResolvedValue(null);
  expect(await readEvidence('F')).toBe('unread');
  forgetEvidenceForTests();
  mocks.stored.mockRejectedValue(new Error('down'));
  expect(await readEvidence('F')).toBe('unread');
  forgetEvidenceForTests();
  mocks.stored.mockResolvedValue({ symbols: SYMBOLS, scores: null, company: null, funds: null, insiders: null, research: null, sessions: null, news: null, industries: null, closes: null });
  expect(await readEvidence('F')).toBe('unread');
  forgetEvidenceForTests();
  mocks.client.mockReturnValue(null);
  expect(await readEvidence('F')).toBe('unread');
});
