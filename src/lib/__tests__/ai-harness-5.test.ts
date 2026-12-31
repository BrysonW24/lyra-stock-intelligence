import { expect, it } from 'vitest';
import { annual, parseCompanyFacts, type FactRow } from '@/lib/sec/parse';

it('later authentic amendment wins three permutations of contradictory old accession', () => {
  const old: FactRow = { start: '2025-01-01', end: '2025-12-31', filed: '2026-02-01',
    form: '10-K', fp: 'FY', accn: '0000000001-26-000001', val: 100 };
  const conflicting: FactRow = { ...old, val: 200 };
  const amended: FactRow = { ...old, filed: '2026-02-03',
    form: '10-K/A', accn: '0000000001-26-000002', val: 120 };
  for (const rows of [
    [old, conflicting, amended], [amended, old, conflicting], [conflicting, amended, old],
  ]) {
    const packet = { facts: { 'us-gaap': { Revenues: { units: { USD: rows } } } } };
    expect(annual(packet, 'Revenues')).toMatchObject([{ val: 120, filed: '2026-02-03' }]);
    expect(parseCompanyFacts(packet, Date.parse('2026-03-01T00:00:00Z'))?.revenue).toBe(120);
  }
});
