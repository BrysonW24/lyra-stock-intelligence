import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { cacheSet, resetCacheForTests } from '@/lib/cache';
import { resetHoldsForTests } from '@/lib/server-hold';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { readMonthlyPrices, resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { resetRecordedClosesForTests } from '@/lib/world/stored';
import { economySeriesById } from '../series';
import { getEconomySnapshot, loadStandIn, sourceOf } from '../snapshot';
import { STAND_INS } from '../stand-ins';

const now = Date.parse('2026-12-21T10:30:00Z');
const past = now - 86_400_000;

function reset() {
  resetCacheForTests();
  resetHoldsForTests();
  resetMonthlyPricesForTests();
  resetRecordedClosesForTests();
}
beforeEach(() => {
  reset();
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
  reset();
});

it('never asks today’s IMF feed on a cold or stale historical read', async () => {
  let calls = 0;
  const read = (at?: number) => readMonthlyPrices(at, async () => {
    calls++;
    return new Response([
      'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE',
      'G001,PNICK,USD,M,2026-M09,100,0',
      'G001,PNICK,USD,M,2026-M10,' + (calls === 1 ? 125 : 180) + ',0',
    ].join('\n'));
  }, 'fixture', 'offline');
  assert.deepEqual(await read(past), { status: 'failed' });
  assert.equal(calls, 0);
  const original = await read();
  assert.deepEqual(original.status === 'ok' && original.prices.Nickel, {
    month: '2026-10', price: 125, monthPct: 25, per: 'tonne',
  });
  vi.setSystemTime(now + 12 * 3_600_000);
  assert.deepEqual(await read(now + 7 * 3_600_000), original);
  assert.equal(calls, 1);
  const revised = await read();
  assert.equal(revised.status === 'ok' && revised.prices.Nickel?.price, 180);
  // Before the revision, the price as it stood then: not the later one, and no longer nothing.
  assert.deepEqual(await read(now), original);
  assert.deepEqual(await read(now - 1), { status: 'failed' });
  assert.equal(calls, 2);
});

it('uses dated observations only for an economic replay, with their own units', async () => {
  let requests = 0;
  const fetchImpl = async (url: string) => {
    requests++;
    return url.includes('/f1.1-data.csv')
      ? new Response('Series ID,FIRMMCRT\n31/10/2026,7.6')
      : new Response(null, { status: 404 });
  };
  const series = (id: string) => sourceOf(economySeriesById(id)!.source);
  await cacheSet('economy:au:v1:' + series('cashRate'), [{ period: '2026-10', value: 9 }], 60);
  for (const [id, period, value] of [['contribGovernment', '2026-Q3', 0.5], ['dollar', '2026-12-17', 0.63]] as const) {
    const source = series(id);
    await cacheSet('economy:au:kept:v1:' + source, {
      source, period, readAt: new Date(past).toISOString(), observations: [{ period, value }],
    }, 60);
  }
  const replay = await getEconomySnapshot({ asOfMs: past, fetchImpl });
  const find = (id: string) => replay.indicators.find((i) => i.id === id)!;
  assert.equal(find('cashRate').provenance, 'unavailable');
  assert.equal(requests, 0);
  assert.deepEqual([find('contribGovernment').value, find('contribGovernment').unit], [0.5, 'points']);
  assert.deepEqual([find('dollar').value, find('dollar').unit, find('dollar').provenance], [0.63, 'usd', 'kept']);
  const rewind = await getEconomySnapshot({ asOfMs: past - 1, fetchImpl });
  assert.equal(rewind.indicators.find((i) => i.id === 'dollar')?.provenance, 'unavailable');
  assert.equal(requests, 0);
  const live = await getEconomySnapshot({ useCache: false, fetchImpl });
  const cash = live.indicators.find((i) => i.id === 'cashRate')!;
  assert.deepEqual([cash.provenance, cash.value, cash.unit], ['live', 7.6, 'percent']);
});

it('requires an explicit offset on a kept RBA reading and never downloads a replacement on replay', async () => {
  const source = sourceOf(STAND_INS.cpi!.spec);
  let requests = 0;
  const fetchImpl = async () => { requests++; return new Response(null, { status: 404 }); };
  for (const [readAt, accepted] of [
    ['2026-12-20T10:30:00', false],
    ['2026-12-20T21:30:00+11:00', true],
    ['2026-12-20T10:30:00.001Z', false],
  ] as const) {
    await cacheSet('economy:au:standin:v1:' + source, {
      source, readAt, period: '2026-10', published: null, observations: [{ period: '2026-10', value: 3.1 }],
    }, 60);
    const result = await loadStandIn('cpi', { asOfMs: past, fetchImpl });
    assert.equal(result?.observations[0]?.value, accepted ? 3.1 : undefined);
  }
  assert.equal(requests, 0);
});

it('applies the same time and zone evidence to historical futures prices and lines', async () => {
  async function gold(timezone: string, at?: number, readAt = '2026-12-19T09:30:00Z') {
    resetRecordedClosesForTests();
    const fetchImpl = async () => Response.json(['2026-12-17', '2026-12-18'].map((day, i) => ({
      symbol: 'GC=F', session_date: day, close: i ? 125 : 100, timezone, read_at: readAt,
    })));
    const read = await readCommodityPrices(at, fetchImpl, 'fixture', 'offline');
    const lines = await readCommodityLines(at, fetchImpl, 'fixture', 'offline');
    assert.equal(read.status, 'ok');
    return [read.prices.Gold?.dayPct, read.prices.Gold?.per, lines.Gold?.closes];
  }
  const priced = [25, 'troy ounce', [100, 125]];
  const absent = [undefined, undefined, undefined];
  assert.deepEqual(await gold('UTC'), priced);
  assert.deepEqual(await gold('UTC', past), absent);
  assert.deepEqual(await gold('CST', past), absent);
  assert.deepEqual(await gold('Etc/UTC', past), priced);
  assert.deepEqual(await gold('America/New_York', past), priced);
  assert.deepEqual(await gold('America/New_York', past, '2026-12-20T10:30:00.001Z'), absent);
});
