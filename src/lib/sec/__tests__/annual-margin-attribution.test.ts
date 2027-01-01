import { strict as assert } from 'node:assert';
import { it } from 'vitest';
import { salesYears } from '../history';
import { parseCompanyFacts, type CompanyFacts, type FactRow } from '../parse';

const now = Date.parse('2026-04-01T00:00:00Z');
const filing = { accession: '0001234567-26-000001', periodEnd: '2025-12-31', filed: '2026-02-01' };
const later = { accn: '0001234567-26-000002', filed: '2026-03-01' };

function usd(val: number, overrides: Partial<FactRow> = {}) {
  const row: FactRow = {
    start: '2025-01-01', end: filing.periodEnd, form: '10-K', fp: 'FY',
    accn: filing.accession, filed: filing.filed, val, ...overrides,
  };
  return { units: { USD: [row] } };
}

function annual(gross: Partial<FactRow>, operating?: Partial<FactRow>) {
  const facts: CompanyFacts = {
    facts: {
      'us-gaap': {
        Revenues: usd(100),
        GrossProfit: usd(80, gross),
        ...(operating && { OperatingIncomeLoss: usd(-12.5, operating) }),
      },
    },
  };
  const figures = parseCompanyFacts(facts, now);
  assert.ok(figures);
  assert.equal(figures.revenue, 100);
  assert.equal(figures.periodEnd, filing.periodEnd);
  assert.equal(figures.filed, filing.filed);
  return figures;
}

it('attributes direct gross and operating margins to the same annual filing as sales', () => {
  const figures = annual({}, {});
  assert.equal(figures.grossMargin, 80);
  assert.equal(figures.operatingMargin, -12.5);
  assert.deepEqual(figures.marginFiling, { ...filing, gross: 80, operating: -12.5 });
});

// A computed percentage alone cannot establish which filing supplied both amounts.
it('withholds attribution when February sales and March gross profit cover the same fiscal year', () => {
  assert.equal(annual(later).marginFiling, undefined);
});

it('requires a matching accession even on the same filing day, and a matching day for the same accession', () => {
  assert.equal(annual({ accn: later.accn }).marginFiling, undefined);
  assert.equal(annual({ filed: later.filed }).marginFiling, undefined);
});

it('requires both fiscal boundaries even for nearby annual periods in one filing', () => {
  assert.equal(annual({ start: '2025-01-02' }).marginFiling, undefined);
  assert.equal(annual({ end: '2025-12-24' }).marginFiling, undefined);
});

it('attributes only the numerator that belongs to the sales filing', () => {
  assert.deepEqual(annual(later, {}).marginFiling, { ...filing, operating: -12.5 });
  assert.deepEqual(annual({}, later).marginFiling, { ...filing, gross: 80 });
});

it('selects a smaller restated total before determining sales growth and margin attribution', () => {
  const prior = { start: '2024-01-01', end: '2024-12-31' };
  const pair = (previous: number, current: number, report: Partial<FactRow>) => ({
    units: { USD: [...usd(previous, { ...prior, ...report }).units.USD, ...usd(current, report).units.USD] },
  });
  const original = { Revenues: pair(80, 120, {}), GrossProfit: usd(96) };
  for (const filed of [later.filed, filing.filed]) {
    const amended = { ...later, filed, form: '10-K/A' };
    const tags = { ...original, SalesRevenueNet: pair(100, 110, amended) };
    const facts = { facts: { 'us-gaap': tags } };
    const result = parseCompanyFacts(facts, now)!;
    assert.equal(result.form, '10-K/A');
    assert.equal(result.revenue, 110);
    assert.ok(Math.abs(result.revenueGrowth! - 10) < 1e-9);
    assert.equal(result.marginFiling, undefined);
    assert.deepEqual(salesYears(facts).map((y) => y.sales), [100, 110]);
    const updated = { ...tags, GrossProfit: usd(44, amended) };
    assert.deepEqual(parseCompanyFacts({ facts: { 'us-gaap': updated } }, now)?.marginFiling,
      { accession: later.accn, periodEnd: filing.periodEnd, filed, gross: 40 });
  }
  const revisedPrior = { ...original, SalesRevenueNet: usd(100, { ...prior, ...later, form: '10-K/A' }) };
  const result = parseCompanyFacts({ facts: { 'us-gaap': revisedPrior } }, now)!;
  assert.ok(Math.abs(result.revenueGrowth! - 20) < 1e-9);
  assert.equal(result.marginFiling?.gross, 80);
});
