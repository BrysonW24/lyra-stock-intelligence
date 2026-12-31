/**
 * REAL FIGURES, not samples. Two RBA publications read on 31 Dec 2026 and checked against each other: the cash rate
 * target from the day each decision took effect (rba.gov.au/statistics/cash-rate/), and the monthly average in table
 * F1.1 (rba.gov.au/statistics/tables/csv/f1.1-data.csv, published 1 Dec 2026). The table goes through Lyra's own reader.
 */
import { expect, it } from 'vitest';
import { parseRbaSeries } from '../rba';

const DECISIONS: [from: string, target: number][] = [
  ['2023-11-08', 4.35], ['2023-12-06', 4.35], ['2024-02-07', 4.35], ['2024-03-20', 4.35], ['2024-05-08', 4.35],
  ['2024-06-19', 4.35], ['2024-08-07', 4.35], ['2024-09-25', 4.35], ['2024-11-06', 4.35], ['2024-12-11', 4.35],
  ['2025-02-19', 4.10], ['2025-04-02', 4.10], ['2025-05-21', 3.85], ['2025-07-09', 3.85], ['2025-08-13', 3.60],
  ['2025-10-01', 3.60], ['2025-11-05', 3.60], ['2025-12-10', 3.60], ['2026-02-04', 3.85], ['2026-03-18', 4.10],
  ['2026-05-06', 4.35], ['2026-06-17', 4.35], ['2026-08-12', 4.35], ['2026-09-30', 4.60], ['2026-11-04', 4.85],
  ['2026-12-09', 4.85],
];
const TABLE = [
  '31/01/2024,4.35', '29/02/2024,4.35', '31/03/2024,4.35', '30/04/2024,4.35', '31/05/2024,4.35', '30/06/2024,4.35',
  '31/07/2024,4.35', '31/08/2024,4.35', '30/09/2024,4.35', '31/10/2024,4.35', '30/11/2024,4.35', '31/12/2024,4.35',
  '31/01/2025,4.35', '28/02/2025,4.25', '31/03/2025,4.10', '30/04/2025,4.10', '31/05/2025,4.01', '30/06/2025,3.85',
  '31/07/2025,3.85', '31/08/2025,3.70', '30/09/2025,3.60', '31/10/2025,3.60', '30/11/2025,3.60', '31/12/2025,3.60',
  '31/01/2026,3.60', '28/02/2026,3.83', '31/03/2026,3.96', '30/04/2026,4.10', '31/05/2026,4.31', '30/06/2026,4.35',
  '31/07/2026,4.35', '31/08/2026,4.35', '30/09/2026,4.36', '31/10/2026,4.60', '30/11/2026,4.83',
];

/** The target on each weekday of a month, averaged. The RBA averages its business days, so a public holiday can move it a little. */
function averageOf(month: string): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const targets: number[] = [];
  for (let at = Date.UTC(year, number - 1, 1); new Date(at).getUTCMonth() === number - 1; at += 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 === 0) continue;
    targets.push(DECISIONS.filter(([from]) => from <= day.toISOString().slice(0, 10)).at(-1)![1]);
  }
  return targets.reduce((sum, target) => sum + target, 0) / targets.length;
}

it('reads 35 real months of the cash rate as the average of 26 real decisions', () => {
  const read = parseRbaSeries(['Publication date,01-Dec-2026', 'Series ID,FIRMMCRT', ...TABLE].join('\n'), 'FIRMMCRT');
  expect(read).toHaveLength(TABLE.length);
  expect([read[0]!.period, read.at(-1)!.period]).toEqual(['2024-01', '2026-11']);
  for (const { period, value } of read) expect(Math.abs(value - averageOf(period)), period).toBeLessThan(0.01);
});

it('keeps the month of a change apart from the target set in it', () => {
  const read = parseRbaSeries(['Publication date,01-Dec-2026', 'Series ID,FIRMMCRT', ...TABLE].join('\n'), 'FIRMMCRT');
  // The target became 4.85 on 4 November 2026. The month's average is lower, which is why Lyra calls it an average.
  expect(read.at(-1)).toEqual({ period: '2026-11', value: 4.83 });
});
