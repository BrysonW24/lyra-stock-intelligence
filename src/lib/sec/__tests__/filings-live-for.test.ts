/** The kept filings of a few companies, in one read of the store and none of SEC. */
import { beforeEach, expect, it, vi } from 'vitest';

const { store, reads } = vi.hoisted(() => ({ store: new Map<string, unknown>(), reads: { count: 0 } }));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => { reads.count += 1; return store.get(key) ?? null; },
  cacheSet: async (key: string, value: unknown) => void store.set(key, value),
}));

import { keptFilingsFor } from '@/lib/sec/filings-live';
import { SCANNED_NAMES } from '@/lib/sec/names';

const NOW = Date.parse('2026-12-31T00:00:00Z');
const [first, second, third, fourth] = SCANNED_NAMES.slice(0, 4).map(([symbol]) => symbol) as [string, string, string, string];
const row = (symbol: string, filed: string) => ({ symbol, form: '8-K', filed, covers: 'Current report: agreement ended', url: `https://www.sec.gov/Archives/${symbol}-${filed}.htm`, readAt: '2026-12-30T00:00:00Z' });

beforeEach(() => {
  store.clear();
  reads.count = 0;
});

it('counts only the wanted companies whose list can be trusted, and dates it by the oldest', async () => {
  store.set('sec:filings:v1', {
    [first]: { readAt: '2026-12-30T02:00:00Z', filings: [row(first, '2026-12-16'), row(first, '2026-11-01')] },
    [second]: { readAt: '2026-12-29T02:00:00Z', filings: [] },
    [third]: { readAt: '2026-12-28T02:00:00Z', filings: [row(third, '2026-12-16')], conflicting: true },
    [fourth]: { readAt: '2026-12-27T02:00:00Z', filings: [row(fourth, '2026-12-16')] },
  });
  const kept = await keptFilingsFor([first, second, third, 'NOT-SCANNED'], NOW);
  expect(kept).toMatchObject({ read: 2, readAt: '2026-12-29T02:00:00Z' });
  expect(kept!.filings.map(({ symbol, filed }) => [symbol, filed])).toEqual([[first, '2026-12-16']]);
  expect(reads.count).toBe(1);
});

it('is null when none of them was read, which is not the same as no filings', async () => {
  expect(await keptFilingsFor([first], NOW)).toBeNull();
  store.set('sec:filings:v1', { [second]: { readAt: '2026-12-29T02:00:00Z', filings: [] } });
  expect(await keptFilingsFor([first], NOW)).toBeNull();
  expect(await keptFilingsFor([second], NOW)).toEqual({ read: 1, readAt: '2026-12-29T02:00:00Z', filings: [] });
});
