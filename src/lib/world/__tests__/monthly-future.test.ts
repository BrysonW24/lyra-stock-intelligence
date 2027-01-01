import { strict as assert } from 'node:assert';
import { it } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';

const header = 'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE';
const row = (month: string, price: number) => `G001,PNICK,USD,M,${month},${price},0`;

it('does not promote a future month above a valid past month', async () => {
  resetCacheForTests();
  resetMonthlyPricesForTests();
  const csv = [header, row('2026-M11', 100), row('2027-M01', 150)].join('\n');
  const fetchImpl = async () => new Response(csv, { status: 200 });
  const result = await readMonthlyAt(Date.parse('2026-12-18T00:00:00Z'), fetchImpl, 'fixture', 'fixture');
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.prices.Nickel, { price: 100, monthPct: null, month: '2026-11', per: 'tonne' });
});

it('accepts the same month after it has occurred', async () => {
  resetCacheForTests();
  resetMonthlyPricesForTests();
  const csv = [header, row('2026-M11', 100), row('2027-M01', 150)].join('\n');
  const fetchImpl = async () => new Response(csv, { status: 200 });
  const result = await readMonthlyAt(Date.parse('2027-02-18T00:00:00Z'), fetchImpl, 'fixture', 'fixture');
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.prices.Nickel, { price: 150, monthPct: null, month: '2027-01', per: 'tonne' });
});

it('keeps a valid current month and requires a new reply before showing January', async () => {
  resetCacheForTests();
  resetMonthlyPricesForTests();
  const csv = [header, row('2026-M12', 100), row('2027-M01', 125)].join('\n');
  let calls = 0;
  const read = async (at: string) => {
    const fetchImpl = async () => { calls++; return new Response(csv); };
    const result = await readMonthlyAt(Date.parse(at), fetchImpl, 'fixture', 'fixture');
    assert.equal(result.status, 'ok');
    return result.prices.Nickel;
  };
  assert.equal((await read('2026-12-31T23:30Z'))?.month, '2026-12');
  assert.equal((await read('2027-01-01T00:30Z'))?.month, '2026-12');
  assert.equal(calls, 1);
  assert.deepEqual(await read('2027-01-01T06:30Z'), { price: 125, monthPct: 25, month: '2027-01', per: 'tonne' });
  assert.equal(calls, 2);
});
