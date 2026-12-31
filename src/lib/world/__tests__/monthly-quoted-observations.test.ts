import { strict as assert } from 'node:assert';
import { it } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';

const header = 'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE,FULL_DESCRIPTION';
const row = (series: string, period: string, value: string, scale = '0') =>
  ['G001', series, 'USD', 'M', period, value, scale, '"Metals, monthly"'].join(',');
const october = row('PURAN', '2026-M10', '80');
const november = row('PURAN', '2026-M11', '100');
const nickel = row('PNICK', '2026-M11', '150');
const now = Date.parse('2026-12-18T00:00:00Z');

function reset() {
  resetCacheForTests();
  resetMonthlyPricesForTests();
}

async function prices(hour: number, ...rows: string[]) {
  const reply = async () => new Response([header, ...rows].join('\r\n'), { status: rows.length ? 200 : 503 });
  const result = await readMonthlyAt(now + hour * 3600000, reply, 'fixture', 'offline');
  if (result.status !== 'ok') throw Error('Expected a usable monthly read');
  return result.prices;
}

it('distinguishes an omitted series, a quoted blank and a later correction in the same unit', async () => {
  reset();
  assert.equal((await prices(0, october, november)).Uranium!.monthPct, 25);
  const omitted = await prices(7, nickel, row('PURAN', '2026-M11', '""', '3'), row('PURAN', '2027-M01', '300'));
  assert.deepEqual(omitted.Uranium, { price: 100, per: 'pound', month: '2026-11', monthPct: 25 });
  const withdrawn = await prices(14, nickel, row('PURAN', '2026-M11', '""'));
  assert.deepEqual(withdrawn.Nickel, { price: 150, per: 'tonne', month: '2026-11', monthPct: null });
  assert.equal(withdrawn.Uranium, undefined);
  assert.equal((await prices(21)).Uranium, undefined);
  assert.equal((await prices(28, nickel, row('PURAN', '2026-M11', '"120"'))).Uranium!.monthPct, 50);
  assert.equal((await prices(35, nickel, row('PURAN', '2026-M10', '""'))).Uranium!.monthPct, null);
});

it('counts a quoted price in the same unordered revision check as a bare one', async () => {
  const other = row('PURAN', '2026-M11', '"120"');
  for (const pair of [[other, november], [november, other]]) {
    reset();
    assert.equal((await prices(0, october, ...pair)).Uranium, undefined);
  }
  reset();
  assert.equal((await prices(0, october, november, row('PURAN', '2026-M11', '"100.00"'))).Uranium!.monthPct, 25);
});

it('only retains a dated omission through the four-month age limit', async () => {
  reset();
  const held = await prices(0, row('PLITH', '2026-M08', '1600'), row('PREODOM', '2026-M07', '900'));
  assert.deepEqual(held.Lithium, { price: 1600, month: '2026-08', monthPct: null, per: 'tonne', product: 'lithium metal' });
  assert.equal(held['Rare earths'], undefined);
  assert.equal((await prices(14 * 24, nickel)).Lithium, undefined);
});

it('reads the requested columns by name across a quoted description without shifting scale', async () => {
  reset();
  const csv = [
    'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,FULL_DESCRIPTION,"OBS_VALUE",SCALE',
    'G001,PREODOM,USD,M,2026-M10,"Mixed, ""rare"" earths",80,0',
    'G001,PREODOM,USD,M,2026-M11,"Mixed, ""rare"" earths","100","0"',
    'G001,PREODOM,USD,M,2026-M11,"Mixed, ""rare"" earths","250","3"',
  ].join('\n');
  const result = await readMonthlyAt(now, async () => new Response(csv), 'fixture', 'offline');
  if (result.status !== 'ok') throw Error('The valid monthly rows disappeared');
  assert.deepEqual(result.prices['Rare earths'], {
    price: 100, month: '2026-11', per: 'tonne', product: 'rare earth carbonate', monthPct: 25,
  });
});

it('keeps the price when an unused description after the last requested field spans lines', async () => {
  reset();
  const detail = november.replace('Metals, monthly', 'Metals,\nmonthly');
  const read = await prices(0, october, detail);
  assert.deepEqual(read.Uranium, { price: 100, per: 'pound', month: '2026-11', monthPct: 25 });
});
