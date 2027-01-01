import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import type { PriceRow } from '@/lib/price-context';
import { getPriceContext } from '@/lib/price-context-live';

const cache = vi.hoisted(() => ({ rows: [] as PriceRow[] }));
vi.mock('@/lib/cache', () => ({ cacheGet: async () => cache.rows, cacheSet: async () => {} }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));

const row = (symbol: string, priceToSales: number, asOf = '2024-02-29'): PriceRow => ({ symbol, pe: -1, priceToSales, asOf });
const own = row('OWN', 6.5);
const peers = Array.from({ length: 20 }, (_, i) => row('P' + i, i + 1));
const invalid = row('BAD', 1, '2024-02-30');
const compare = (rows: PriceRow[], now = '2024-03-01T00:01:00Z') => {
  cache.rows = [own, ...rows];
  return getPriceContext(own.symbol, new Date(now));
};

it('includes leap day for seven UTC days but not eight', async () => {
  assert.equal((await compare(peers, '2024-03-07T23:59:00Z'))?.others, 20);
  assert.equal(await compare(peers, '2024-03-08T00:00:00Z'), null);
});

it('cannot use a rollover date to turn 19 eligible peers into 20', async () => {
  assert.equal((await compare(peers))?.middle, 10.5);
  assert.equal(await compare([...peers.slice(0, 19), invalid]), null);
});

it('keeps the median and the exact 14 of 20 threshold when an invalid peer is added', async () => {
  const ctx = await compare([...peers, invalid]);
  assert.ok(ctx);
  assert.deepEqual([ctx.measure, ctx.others, ctx.middle, ctx.place], ['sales', 20, 10.5, 'cheaper']);
  assert.deepEqual(ctx.othersAsOf, { from: '2024-02-29', to: '2024-02-29' });
});
