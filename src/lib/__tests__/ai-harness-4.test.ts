import { expect, it } from 'vitest';
import { annual } from '@/lib/sec/parse';

it('keeps 52 and 53 week annual periods while ignoring an overlapping quarter', () => {
  const rows = [
    { start: '2024-01-01', end: '2024-12-29', filed: '2025-02-01', form: '10-K', fp: 'FY', val: 100 },
    { start: '2024-12-30', end: '2026-01-04', filed: '2026-02-10', form: '10-K', fp: 'FY', val: 120 },
    { start: '2025-10-01', end: '2026-01-04', filed: '2026-02-15', form: '10-K', fp: 'FY', val: 40 },
  ];
  const packet = { facts: { 'us-gaap': { Revenues: { units: { USD: rows } } } } };
  expect(annual(packet, 'Revenues').map((point) => [point.end, point.val])).toEqual([
    ['2024-12-29', 100], ['2026-01-04', 120],
  ]);
});
