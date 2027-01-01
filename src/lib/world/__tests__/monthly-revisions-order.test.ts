import { strict as assert } from 'node:assert';
import { it } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';

const header = 'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE';
const nickel = (month: string, value: string) => 'G001,PNICK,USD,M,2026-M' + month + ',' + value + ',0';
const uranium = 'G001,PURAN,USD,M,2026-M11,65,0';
const october = nickel('10', '100');
const november = nickel('11', '125');
function reset() {
  resetCacheForTests();
  resetMonthlyPricesForTests();
}

async function prices(hour: number, ...rows: string[]) {
  const now = Date.parse('2026-12-18T00:00Z') + hour * 3_600_000;
  const fetchImpl = async () => new Response([header, ...rows].join('\n'), { status: rows.length ? 200 : 503 });
  const result = await readMonthlyAt(now, fetchImpl, 'fixture', 'fixture');
  assert.equal(result.status, 'ok');
  return result.prices;
}

it('withholds an ambiguous newest month in either order without promoting an older price', async () => {
  const other = nickel('11', '75');
  const results = [];
  for (const pair of [[november, other], [other, november]]) {
    reset();
    const read = await prices(0, october, ...pair, uranium);
    assert.deepEqual(read.Uranium, { price: 65, monthPct: null, month: '2026-11', per: 'pound' });
    results.push(read.Nickel);
  }
  assert.deepEqual(results, [undefined, undefined]);
});

it('keeps the latest price but no move against a conflicting prior month', async () => {
  const other = nickel('10', '200');
  for (const pair of [[october, other], [other, october], [october, other, october]]) {
    reset();
    const read = await prices(0, ...pair, november);
    assert.deepEqual(read.Nickel, { price: 125, monthPct: null, month: '2026-11', per: 'tonne' });
  }
});

it('accepts equivalent prices and a newer unambiguous revision', async () => {
  reset();
  const read = await prices(0, october, november, nickel('11', '125.00'));
  assert.equal(read.Nickel!.monthPct, 25);
  const revised = await prices(7, nickel('11', '150'));
  assert.equal(revised.Nickel!.monthPct, 50);
});

it('keeps the conflict across cache hits, omissions and outages until the same month is resolved', async () => {
  reset();
  assert.equal((await prices(0, october, november)).Nickel!.price, 125);
  assert.equal((await prices(7, november, nickel('11', '75'))).Nickel, undefined);
  assert.equal((await prices(8)).Nickel, undefined);
  assert.equal((await prices(14, uranium)).Nickel, undefined);
  assert.equal((await prices(21)).Nickel, undefined);
  assert.equal((await prices(28, nickel('11', '150'))).Nickel!.monthPct, 50);
});

it('separates a supplied blank from an omitted series or a different scale', async () => {
  reset();
  await prices(0, october, november, uranium);
  assert.equal((await prices(7, uranium)).Nickel!.monthPct, 25);
  const wrongScale = 'G001,PNICK,USD,M,2026-M11,,3';
  assert.equal((await prices(14, wrongScale, uranium)).Nickel!.price, 125);
  const priorBlank = await prices(21, nickel('10', ''), uranium);
  assert.equal(priorBlank.Nickel!.monthPct, null);
  const latestBlank = await prices(28, nickel('11', ''), november, uranium);
  assert.equal(latestBlank.Nickel, undefined);
  assert.equal(latestBlank.Uranium!.month, '2026-11');
  assert.equal((await prices(35, october, november)).Nickel!.monthPct, 25);
});
