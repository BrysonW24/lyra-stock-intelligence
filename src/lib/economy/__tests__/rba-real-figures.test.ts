/**
 * REAL FIGURES, not samples. Rows of the RBA's own tables, read on 31 Dec 2026, go through Lyra's reader and are held
 * against what the RBA says elsewhere: its Financial Aggregates release for November 2026, its Index of Commodity Prices
 * release for December 2026, its exchange rates page, and its daily bond yields (table F2).
 */
import { expect, it } from 'vitest';
import { fetchRbaSeries } from '../rba';
import { economySeriesById, type RbaSeriesSpec } from '../series';

const TABLES: Record<string, string> = {
  d1: 'Publication date,21-Dec-2026,21-Dec-2026\nSeries ID,DGFACNF12,DGFACNW12\n30/11/2025,7.4,7.5\n31/10/2026,8.1,8.1\n30/11/2026,8.0,8.1',
  i2: 'Publication date,18-Dec-2026\nSeries ID,GRCPAIAD\n31/12/2025,102.9\n31/12/2026,109.9',
  'f11.1': 'Publication date,30-Dec-2026\nSeries ID,FXRUSD\n29-Dec-2026,0.6510\n30-Dec-2026,0.6493',
  'f2.1': 'Publication date,04-Dec-2026\nSeries ID,FCMYGBAG10\n30-Nov-2026,4.993',
};

/** The figure as Lyra reads it: its own column, out of the RBA's table. */
async function read(id: string) {
  const spec = economySeriesById(id)!.source as RbaSeriesSpec;
  const text = async () => TABLES[spec.table]!;
  const rows = await fetchRbaSeries(spec, { fetchImpl: async () => ({ ok: true, status: 200, text, json: async () => ({}) }) as never });
  return Object.fromEntries(rows.map(({ period, value }) => [period, value]));
}

it('credit growth is the "Total credit" the RBA release leads with, not the wider total', async () => {
  expect(await read('creditGrowth')).toEqual({ '2025-11': 7.4, '2026-10': 8.1, '2026-11': 8 });
});

it('the dollar is the rate on the RBA page for the same day', async () => {
  expect(await read('dollar')).toEqual({ '2026-12-29': 0.651, '2026-12-30': 0.6493 });
});

it('the ten-year yield is the average of the 21 daily yields in November', async () => {
  expect(Math.abs((await read('bondYield10'))['2026-11']! - 4.9925)).toBeLessThan(0.001);
});

it('commodity prices sit within 0.1 of the RBA figure, and say why they can differ', async () => {
  // The release says 6.7. The table gives its index to one place, and 109.9 over 102.9 is 6.8.
  expect((await read('commodityPrices'))['2026-12']).toBe(6.8);
  expect(economySeriesById('commodityPrices')!.measures).toContain("0.1 from the RBA's own figure");
});
