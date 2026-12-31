/**
 * REAL FIGURES, not samples. Rows of the RBA's own tables F5, H1 and I1, read on 31 Dec 2026, go through Lyra's reader and
 * are held against another published figure: the RBA's cash rate target, the ABS's national accounts for the September
 * quarter 2026, and the ABS's balance of payments for the same quarter over the nominal GDP in table H1.
 */
import { expect, it } from 'vitest';
import { fetchRbaSeries } from '../rba';
import { economySeriesById, type RbaSeriesSpec } from '../series';

// Each table keeps a neighbouring column, so a read of the wrong one fails.
const TABLES: Record<string, string> = {
  f5: 'Publication date,07-Dec-2026,07-Dec-2026\nSeries ID,FILRHLBVS,FILRHLBVD\n31-Jan-2026,8.02,6.05\n30-Sep-2026,8.77,6.80\n31-Oct-2026,9.02,7.05\n30-Nov-2026,9.27,7.30',
  h1: 'Publication date,03-Dec-2026,03-Dec-2026\nSeries ID,GGDPECCPGDP,GOPITT\n30/06/2025,710121,98.9\n30/09/2025,721670,99.3\n30/06/2026,744212,99.2\n30/09/2026,760160,101.4',
  i1: 'Publication date,03-Dec-2026,03-Dec-2026\nSeries ID,HTBGSCPGDP,HCAGSCPGDP\n30/06/2026,-1.4,-4.4\n30/09/2026,-1.7,-5.0',
};

/** The figure as Lyra reads it: its own column, out of the RBA's table. */
async function read(id: string) {
  const spec = economySeriesById(id)!.source as RbaSeriesSpec;
  const text = async () => TABLES[spec.table]!;
  const rows = await fetchRbaSeries(spec, { fetchImpl: async () => ({ ok: true, status: 200, text, json: async () => ({}) }) as never });
  return Object.fromEntries(rows.map(({ period, value }) => [period, value]));
}

it('the home loan rate is the standard variable rate, and rose by as much as the cash rate target', async () => {
  const rate = await read('homeLoanRate');
  expect(rate).toEqual({ '2026-01': 8.02, '2026-09': 8.77, '2026-10': 9.02, '2026-11': 9.27 });
  // The target went from 3.60 in January to 4.85 on 4 November.
  expect(rate['2026-11']! - rate['2026-01']!).toBeCloseTo(4.85 - 3.6, 5);
});

it('terms of trade sit within 0.1 of the ABS figure, and say why they can differ', async () => {
  const change = await read('termsOfTrade');
  expect(change).toEqual({ '2026-Q2': 0.3, '2026-Q3': 2.11 });
  // The ABS says 2.2. The table gives its index to one place, and 101.4 over 99.3 is 2.1.
  expect(Math.abs(Number(change['2026-Q3']!.toFixed(1)) - 2.2)).toBeLessThan(0.101);
  expect(economySeriesById('termsOfTrade')!.measures).toContain("0.1 from the ABS's own figure");
});

it('the current account is the ABS deficit over nominal GDP, below zero', async () => {
  const share = await read('currentAccount');
  expect(share).toEqual({ '2026-Q2': -4.4, '2026-Q3': -5 });
  // ABS deficits, in millions: 32,800 in June as revised, 37,700 in September.
  expect(share['2026-Q2']).toBeCloseTo((-32_800 / 744_212) * 100, 1);
  expect(share['2026-Q3']).toBeCloseTo((-37_700 / 760_160) * 100, 1);
});
