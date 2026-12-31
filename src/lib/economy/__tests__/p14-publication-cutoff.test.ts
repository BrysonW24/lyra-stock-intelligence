import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { resetHoldsForTests } from '@/lib/server-hold';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';
import type { FetchImpl } from '../abs';
import { getEconomySnapshot, loadStandIn } from '../snapshot';

const change = Date.parse('2026-11-05T13:00:00Z'); // Start of 6 November in Sydney.
const first = change - 8 * 3_600_000;

function reset() {
  resetCacheForTests();
  resetHoldsForTests();
  resetMonthlyPricesForTests();
}
beforeEach(reset);
afterEach(() => {
  vi.useRealTimers();
  reset();
});

it('keeps the October observation separate from the day its revised RBA column was published', async () => {
  vi.useFakeTimers();
  async function read(at: number, published: string, value: number) {
    vi.setSystemTime(at);
    const fetchImpl: FetchImpl = async (url) => {
      if (!/\/(f1\.1|g4)-data\.csv$/.test(url)) return new Response(null, { status: 404 });
      return new Response([
        'Publication date,02-Nov-2026,' + published + ',' + published,
        'Series ID,OTHER,FIRMMCRT,GCPIAGYPM',
        '30/09/2026,10,3,3',
        '31/10/2026,11,' + value + ',' + value,
      ].join('\n'));
    };
    const { indicators } = await getEconomySnapshot({ fetchImpl });
    const cash = indicators.find((i) => i.id === 'cashRate')!;
    const cpi = await loadStandIn('cpi', { fetchImpl });
    return [cash.provenance, cash.history.at(-1)?.value, cpi?.observations.at(-1)?.value];
  }

  assert.deepEqual(await read(first, '02-Nov-2026', 3.1), ['live', 3.1, 3.1]);
  assert.deepEqual(await read(change - 1, '06-Nov-2026', 4.5), ['unavailable', undefined, 3.1]);
  assert.deepEqual(await read(change + 1, '06-Nov-2026', 4.5), ['live', 4.5, 4.5]);
  // Rewind one millisecond on the same Sydney day, then return to the known read.
  assert.deepEqual(await read(change, '06-Nov-2026', 4.5), ['unavailable', undefined, undefined]);
  assert.deepEqual(await read(change + 1, '06-Nov-2026', 4.5), ['live', 4.5, 4.5]);
});

it('does not backdate a cached monthly revision or overwrite it on an earlier request', async () => {
  let requests = 0;
  const read = (at: number, price: number) => readMonthlyAt(at, async () => {
    requests++;
    return new Response([
      'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE',
      'G001,PNICK,USD,M,2026-M09,100,0',
      'G001,PNICK,USD,M,2026-M10,' + price + ',0',
    ].join('\n'));
  }, 'fixture', 'offline');
  const original = await read(first, 125);
  assert.equal(original.status === 'ok' && original.prices.Nickel?.monthPct, 25);
  const revised = await read(change, 150);
  assert.equal(revised.status === 'ok' && revised.prices.Nickel?.monthPct, 50);
  assert.deepEqual(await read(change - 1, 125), { status: 'failed' });
  assert.deepEqual(await read(change, 125), revised);
  assert.equal(requests, 2);
});
