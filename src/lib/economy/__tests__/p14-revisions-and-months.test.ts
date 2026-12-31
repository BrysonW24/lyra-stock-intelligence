import { strict as assert } from 'node:assert';
import { beforeEach, it } from 'vitest';
import { tileOf } from '@/components/economy/figure-tile';
import { cacheSet, resetCacheForTests } from '@/lib/cache';
import { resetHoldsForTests } from '@/lib/server-hold';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';
import type { FetchImpl } from '../abs';
import { readEconomy } from '../read';
import { newerDueSince, nextAbsReleaseAt } from '../release-dates';
import { economySeriesById } from '../series';
import { getEconomySnapshot, loadKept, sourceOf, storeDaily } from '../snapshot';

beforeEach(() => {
  resetCacheForTests();
  resetHoldsForTests();
  resetMonthlyPricesForTests();
});

type Point = [string, number | null];
function reply(routes: Record<string, Point[]>): FetchImpl {
  return async (url) => {
    const rows = Object.entries(routes).find(([key]) => url.includes(key))?.[1];
    if (!rows) return new Response(null, { status: 404 });
    const observation = [{ id: 'TIME_PERIOD', values: rows.map(([id]) => ({ id })) }];
    const observations = Object.fromEntries(rows.map(([, v], index) => [index, [v]]));
    return Response.json({ data: { structures: [{ dimensions: { observation } }], dataSets: [{ observations }] } });
  };
}

const cpiKey = '3.10001.10.50.M';
const source = sourceOf(economySeriesById('cpi')!.source);
const run = [2.1, 2.3, 2.6].map((value, n) => ({ period: ['2026-09', '2026-10', '2026-11'][n]!, value }));
const cpiFrom = async (points: Point[]) => {
  const snapshot = await getEconomySnapshot({ fetchImpl: reply({ [cpiKey]: points }) });
  return snapshot.indicators.find((i) => i.id === 'cpi')!;
};

it('shows the same revised CPI run in the daily cache, the kept copy and the tile', async () => {
  assert.equal(await storeDaily('cpi', source, run), true);
  const change = [{ period: '2026-11', value: 2.4 }];
  assert.equal(await storeDaily('cpi', source, change), true);
  assert.equal(await storeDaily('cpi', source, change), false);
  const cpi = await cpiFrom([]);
  assert.deepEqual(cpi.history, (await loadKept(source))?.observations);
  assert.equal(cpi.direction, 'up');
  assert.deepEqual(tileOf(cpi, '2026-12-02', false).values, [2.1, 2.3, 2.4]);
});

it('checks a page fetch against the same history even after the ordinary cache expires', async () => {
  await storeDaily('cpi', source, run);
  await cacheSet('economy:au:v1:' + source, [], 1);
  assert.equal((await cpiFrom([['2026-10', 9]])).provenance, 'unavailable');
  assert.deepEqual((await cpiFrom([['2026-11', 2.2]])).history.map((p) => p.value), [2.1, 2.3, 2.2]);
  assert.equal((await cpiFrom([])).direction, 'down');
});

it('requires the final month of the latest wage quarter before comparing pay and prices', async () => {
  for (const june of [4, null]) {
    const fetchImpl = reply({
      'M2.NNDI_PCA.20.AUS.Q': [['2026-Q2', 0.2]],
      'M1.NNDI_PCA.20.AUS.Q': [['2025-Q2', 100], ['2026-Q2', 102]],
      '3.THRPEB.7.TOT.10.AUS.Q': [['2026-Q1', 3], ['2026-Q2', 5]],
      [cpiKey]: [['2026-03', 2], ['2026-06', june], ['2026-07', 3.5]],
    });
    const { indicators } = await getEconomySnapshot({ useCache: false, fetchImpl });
    const wages = indicators.find((i) => i.id === 'realWages')!;
    const living = readEconomy(indicators).questions.find((q) => q.id === 'living')!;
    assert.equal(tileOf(wages, '2026-09-02', false).figure, june === null ? 'Not read' : '1.0%');
    assert.equal(living.verdict, june === null ? 'unknown' : 'improving');
    assert.equal(living.because.includes('realWages'), june !== null);
  }
});

it('recognises the Sydney 11:30 release in both summer and winter', () => {
  for (const iso of ['2027-01-06T00:30:00Z', '2027-05-26T01:30:00Z']) {
    const at = new Date(iso);
    const before = new Date(at.getTime() - 1);
    assert.deepEqual(nextAbsReleaseAt('cpi', before), at);
    assert.equal(newerDueSince('cpi', before, before), null);
    assert.equal(newerDueSince('cpi', before, at), iso.slice(0, 10));
  }
});

it('distinguishes a withdrawn IMF month from an omitted series, and accepts a later correction', async () => {
  const header = 'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE';
  const prices = async (hour: number, ...rows: string[]) => {
    const fetchImpl = async () => new Response([header, ...rows].join('\n'));
    const read = await readMonthlyAt(Date.parse('2026-12-02T00:00Z') + hour * 3600000, fetchImpl, 'fixture', 'offline');
    assert.equal(read.status, 'ok');
    return read.prices;
  };
  const oct = 'G001,PNICK,USD,M,2026-M10,';
  const nov = 'G001,PNICK,USD,M,2026-M11,110,0';
  const first = await prices(0, oct + '100,0', nov, 'G001,PURAN,USD,M,2026-M11,65,0');
  assert.equal(first.Nickel!.per, 'tonne');
  assert.equal(first.Nickel!.monthPct!.toFixed(1), '10.0');
  const second = await prices(7, oct + ',0', nov, 'G001,PNICK,USD,M,2027-M01,120,0', 'G001,PURAN,USD,M,2026-M13,80,0');
  assert.equal(second.Nickel!.month, '2026-11');
  assert.equal(second.Nickel!.monthPct, null);
  assert.deepEqual(second.Uranium, { month: '2026-11', price: 65, monthPct: null, per: 'pound' });
  assert.equal((await prices(8)).Nickel!.monthPct, null);
  assert.equal((await prices(14, oct + '125,0', nov)).Nickel!.monthPct!.toFixed(1), '-12.0');
  assert.equal((await prices(21, 'G001,PNICK,USD,M,2026-M11,,0')).Nickel, undefined);
});
