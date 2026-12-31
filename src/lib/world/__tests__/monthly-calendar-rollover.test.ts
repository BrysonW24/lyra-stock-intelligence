import { strict as assert } from 'node:assert';
import { it } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { readMonthlyAt } from '@/lib/world/__tests__/monthly-clock';

const head = 'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE';
const price = (month: string, value: number) => 'G001,PREODOM,USD,M,' + month + ',' + value + ',0';
const january = price('2027-M01', 125);

async function change(...rows: string[]) {
  resetCacheForTests();
  resetMonthlyPricesForTests();
  const fetchImpl = async () => new Response([head, ...rows, january].join('\n'));
  const read = await readMonthlyAt(Date.parse('2027-02-20T01:00Z'), fetchImpl, 'offline', 'offline');
  assert.equal(read.status, 'ok');
  const average = read.prices['Rare earths']!;
  assert.equal(average.month, '2027-01');
  return average.monthPct;
}

it('distinguishes an unchanged December average from an absent December across year-end', async () => {
  assert.equal(await change(price('2026-M12', 125)), 0);
  assert.equal(await change(price('2026-M11', 125)), null);
  assert.equal(await change(), null);
});

it('does not allow month zero to supply or replace December', async () => {
  const invalid = price('2027-M00', 125);
  assert.equal(await change(invalid), null);
  assert.equal(await change(price('2026-M12', 100), invalid), 25);
  assert.equal(await change(price('2026-M12', 100), price('2026-M13', 125)), 25);
});
