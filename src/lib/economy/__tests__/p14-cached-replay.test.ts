import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { cacheSet, resetCacheForTests } from '@/lib/cache';
import { resetHoldsForTests } from '@/lib/server-hold';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { readMonthlyPrices, resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { resetRecordedClosesForTests } from '@/lib/world/stored';
import { economySeriesById } from '../series';
import { getEconomySnapshot, sourceOf } from '../snapshot';
import { STAND_INS } from '../stand-ins';

const revision = Date.parse('2026-12-21T10:30:00Z');
const original = revision - 8 * 3_600_000;
function reset() {
  resetCacheForTests();
  resetHoldsForTests();
  resetRecordedClosesForTests();
  resetMonthlyPricesForTests();
}
beforeEach(() => {
  reset();
  vi.useFakeTimers();
  vi.setSystemTime(revision + 1);
});
afterEach(() => {
  vi.useRealTimers();
  reset();
});

it('does not reconstruct a replaced cash rate or CPI from an undated cache or a download', async () => {
  const cash = sourceOf(economySeriesById('cashRate')!.source);
  const cpi = sourceOf(STAND_INS.cpi!.spec);
  const save = async (time: number, value: number) => {
    const copy = { period: '2026-10', readAt: new Date(time).toISOString(), observations: [{ period: '2026-10', value }] };
    await cacheSet('economy:au:kept:v1:' + cash, { ...copy, source: cash }, 60);
    await cacheSet('economy:au:standin:v1:' + cpi, { ...copy, source: cpi, published: null }, 60);
    await cacheSet('economy:au:v1:' + cash, copy.observations, 60);
  };
  let requests = 0;
  const fetchImpl = async () => { requests++; return new Response(null, { status: 404 }); };
  async function check(asOfMs: number, expected?: number) {
    const { indicators } = await getEconomySnapshot({ asOfMs, kept: true, charts: true, fetchImpl });
    for (const id of ['cashRate', 'cpi']) {
      const point = indicators.find((i) => i.id === id)!;
      assert.equal(point.direction, undefined);
      if (expected === undefined) {
        assert.equal(point.provenance, 'unavailable');
        assert.ok(Number.isNaN(point.value) && Number.isNaN(point.previous));
        assert.deepEqual(point.history, []);
        assert.equal(point.chartHistory, undefined);
        assert.equal(point.kept, undefined);
      } else {
        assert.equal(point.provenance, 'kept');
        assert.equal(point.value, expected);
        assert.equal(point.kept?.readAt, new Date(asOfMs).toISOString());
        if (id === 'cpi') assert.equal(point.kept?.via, 'G4');
      }
    }
    assert.equal(requests, 0);
  }
  await save(original, 3.1);
  await check(original, 3.1);
  await save(revision, 4.5);
  await check(revision, 4.5);
  await check(revision - 1);
  await check(original);
  await check(revision, 4.5);
});

it('replays stale monthly evidence without refreshing it or substituting a backdated v2 copy', async () => {
  let requests = 0;
  const read = (asOf: number) => readMonthlyPrices(asOf, async () => {
    requests++;
    return new Response(null, { status: 404 });
  }, 'fixture', 'offline');
  const copy = (readAt: number, price: number) => ({
    readAt, rows: [{ code: 'PNICK', month: '2026-09', price: 100 }, { code: 'PNICK', month: '2026-10', price }],
  });
  await cacheSet('commodities:imf-monthly:v2', copy(original, 999), 60);
  assert.deepEqual(await read(original), { status: 'failed' });
  const key = 'commodities:imf-monthly:v3';
  await cacheSet(key, copy(original, 125), 60);
  const before = await read(revision - 1);
  assert.equal(before.status === 'ok' && before.prices.Nickel?.monthPct, 25);
  await cacheSet(key, copy(revision, 150), 60);
  const after = await read(revision);
  assert.equal(after.status === 'ok' && after.prices.Nickel?.monthPct, 50);
  assert.deepEqual(await read(revision - 1), { status: 'failed' });
  assert.deepEqual(await read(revision), after);
  assert.equal(requests, 0);
});

it('keeps a cached historical line and its price scoped to the same millisecond', async () => {
  let reads = 0;
  const store = async () => {
    reads++;
    return Response.json(['2026-12-17', '2026-12-18'].map((session_date, i) => ({
      symbol: 'GC=F', session_date, timezone: 'America/New_York', close: i ? 125 : 100,
      read_at: new Date(i ? revision : original).toISOString(),
    })));
  };
  async function pair(at: number) {
    const quote = await readCommodityPrices(at, store, 'fixture', 'offline');
    const lines = await readCommodityLines(at, store, 'fixture', 'offline');
    assert.equal(quote.status, 'ok');
    return [quote.prices.Gold?.dayPct, lines.Gold?.closes];
  }
  const available = [25, [100, 125]];
  assert.deepEqual(await pair(revision), available);
  assert.deepEqual(await pair(revision), available);
  assert.equal(reads, 2);
  assert.deepEqual(await pair(revision - 1), [undefined, undefined]);
  assert.deepEqual(await pair(revision - 1), [undefined, undefined]);
  assert.equal(reads, 4);
  assert.deepEqual(await pair(revision), available);
});
