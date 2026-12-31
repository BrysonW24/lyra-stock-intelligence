/** Proposed offline fixture; copy into pinned src/lib/sec/__tests__/ for Vitest. */
import { expect, it } from 'vitest';
import { annual, parseCompanyFacts, type FactRow } from '@/lib/sec/parse';

const base: FactRow = { start: '2025-01-01', end: '2025-12-31', filed: '2026-02-01',
  fp: 'FY', form: '10-K', accn: '0000000001-26-000001', val: 100 };
const facts = (usd: FactRow[], shares: FactRow[] = []) => ({
  facts: { 'us-gaap': { Revenues: { units: { USD: usd, shares } } } },
});
const now = Date.parse('2026-03-01T00:00:00Z');

it('keeps repeated equal facts, ignores a changed unit, and accepts a real amendment', () => {
  const amended = { ...base, form: '10-K/A', accn: '0000000001-26-000002', val: 120 };
  for (const rows of [[base, base, amended], [amended, base, base]]) {
    const packet = facts(rows, [{ ...base, val: 900 }]);
    expect(annual(packet, 'Revenues')).toHaveLength(1);
    expect(annual(packet, 'Revenues')[0]?.val).toBe(120);
    expect(parseCompanyFacts(packet, now)?.revenue).toBe(120);
  }
});
it('withholds an ambiguous same-accession amount in either order', () => {
  const conflict = { ...base, val: 200 };
  for (const rows of [[base, conflict], [conflict, base]]) {
    const packet = facts(rows);
    expect(annual(packet, 'Revenues')).toEqual([]);
    expect(parseCompanyFacts(packet, now)?.revenue ?? null).toBeNull();
  }
});
