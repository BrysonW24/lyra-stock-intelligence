import { describe, expect, it } from 'vitest';
import { knownBy, parseCompanyFacts, type CompanyFacts, type FactRow } from '../parse';
import { annualPerformance, percentage, quarterlyPerformance, valuationHistory } from '../performance';
import { quarterlyFigures, type Quarter } from '../quarters';
import { COMPANY_FACTS, PRINTED, reportDay } from './fixtures/company-periods';

const million = 1_000_000;
const on = (day: string) => Date.parse(`${day}T23:00:00Z`);

describe('reporting history independently reconciles to the printed statements', () => {
  it.each(PRINTED.map((row) => [`${row.symbol} ${row.periodEnd}`, row] as const))('%s', (_name, printed) => {
    const filed = reportDay(printed.symbol, printed.periodEnd);
    const [row] = annualPerformance(knownBy(COMPANY_FACTS[printed.symbol]!, on(filed)), false);
    expect(row?.periodEnd).toBe(printed.periodEnd);
    expect(row?.filing?.filed).toBe(filed);
    // Snowflake prints thousands. The other cash and earnings statements print millions.
    const half = (printed.symbol === 'SNOW' ? 0.0005 : 0.5) + 1e-9;
    const checkMoney = (value: number | null, original: number, rounding = half) => {
      expect(value).not.toBeNull();
      expect(Math.abs(value! / million - original)).toBeLessThanOrEqual(rounding);
    };
    const checkRatio = (value: number | null, top: number, bottom: number, topRounding = half, subtract = 0) => {
      expect(value).not.toBeNull();
      const bounds = [top - topRounding, top + topRounding]
        .flatMap((numerator) => [bottom - half, bottom + half].map((denominator) => (numerator / denominator - subtract) * 100));
      expect(value!).toBeGreaterThanOrEqual(Math.min(...bounds) - 1e-9);
      expect(value!).toBeLessThanOrEqual(Math.max(...bounds) + 1e-9);
    };
    checkMoney(row!.sales, printed.revenue);
    checkMoney(row!.profit, printed.netIncome);
    checkMoney(row!.freeCash, printed.operatingCash - printed.capex, 2 * half);
    checkRatio(row!.growth, printed.revenue, printed.priorRevenue, half, 1);
    if (printed.grossProfit !== null) checkRatio(row!.grossMargin, printed.grossProfit, printed.revenue);
    checkRatio(row!.operatingMargin, printed.operatingIncome, printed.revenue);
    if (printed.netIncome <= 0) expect(row!.cashConversion).toBeNull();
    else checkRatio(row!.cashConversion, printed.operatingCash - printed.capex, printed.netIncome, 2 * half);
  });
});

const filing = (accession: string, filed: string, form = '10-Q') => ({ accession, filed, form });
const q1 = filing('0000000001-26-000001', '2026-04-21');
const q2 = filing('0000000001-26-000002', '2026-07-21');
const start = '2026-01-01';
const end1 = '2026-03-31';
const end2 = '2026-06-30';

function flow(source: typeof q1, end: string, val: number, from = start): FactRow {
  return { start: from, end, val, accn: source.accession, filed: source.filed, form: source.form, fp: source.form === '10-K' ? 'FY' : 'Q1' };
}

function factsOf(tags: Record<string, FactRow[]>): CompanyFacts {
  return { facts: { 'us-gaap': Object.fromEntries(Object.entries(tags).map(([tag, rows]) => [tag, { units: { USD: rows } }])) } };
}

function quarter(source: typeof q1, periodStart: string, periodEnd: string, sales: number, profit: number): Quarter {
  return { periodStart, periodEnd, fiscalYear: null, fiscalQuarter: null, sales: { ...source, value: sales }, netIncome: { ...source, value: profit }, operatingProfit: { ...source, value: 20 }, grossProfit: null };
}

it('subtracts cumulative cash only within a fiscal year, names both reports and preserves a loss', () => {
  const facts = factsOf({
    NetCashProvidedByUsedInOperatingActivities: [flow(q1, end1, 30), flow(q2, end2, 42)],
    PaymentsToAcquirePropertyPlantAndEquipment: [flow(q1, end1, 5), flow(q2, end2, 25)],
    OperatingIncomeLoss: [flow(q2, end2, 20, '2026-04-01')],
    Revenues: [flow(q2, end2, 100, '2026-04-01'), flow(q2, '2025-06-30', 80, '2025-04-01')],
    LongTermDebt: [{ ...flow(q2, end2, 40), start: undefined }],
  });
  const quarters = [quarter(q1, start, end1, 80, 20), quarter(q2, '2026-04-01', end2, 100, -4)];
  const [second, first] = quarterlyPerformance(facts, quarters, false);
  expect(first).toMatchObject({ freeCash: 25, cashConversion: 125 });
  expect(second).toMatchObject({ growth: 25, operatingMargin: 20, profit: -4, freeCash: -8, cashConversion: null, longTermDebt: 40, otherFilings: [q1] });

  const revised = [{ ...quarters[0]!, sales: { ...quarters[0]!.sales!, revisions: [{ ...q2, value: 65 }] } }, quarters[1]!];
  expect(quarterlyPerformance(facts, revised, false)[0]?.freeCash).toBeNull();
  expect(quarterlyPerformance(facts, [quarters[1]!], false)[0]?.freeCash).toBeNull();
});

it('does not divide across different filings or through a zero, loss, or non-finite denominator', () => {
  const original = quarter(q1, start, end1, 100, 30);
  const mixed = { ...original, operatingProfit: { ...q2, value: 999 } };
  expect(quarterlyPerformance(factsOf({}), [mixed], false)[0]?.operatingMargin).toBeNull();
  expect([0, -10, Infinity, NaN].map((bottom) => percentage(3, bottom))).toEqual([null, null, null, null]);
  expect(percentage(-10, 20)).toBe(-50);
});

it('reconciles Microsoft Q4 revenue growth using the comparatives in the same 10-K and 10-Q', () => {
  // Read from Microsoft's 2026 10-K and Q3 10-Q, in millions. Its Q4 release confirms both differences.
  const year = filing('0001193125-26-323660', '2026-07-29', '10-K');
  const nine = filing('0001193125-26-191507', '2026-04-29');
  const annual = [flow(year, '2026-06-30', 331_839 * million, '2025-07-01'), flow(year, '2025-06-30', 281_724 * million, '2024-07-01')];
  const currentNine = flow(nine, '2026-03-31', 241_832 * million, '2025-07-01');
  const priorNineTotal = 205_283 * million;
  const priorNine = flow(nine, '2025-03-31', priorNineTotal, '2024-07-01');
  const facts = factsOf({ RevenueFromContractWithCustomerExcludingAssessedTax: [...annual, currentNine, priorNine] });
  const quarters = quarterlyFigures(facts);
  const [q4] = quarterlyPerformance(facts, quarters, false);
  expect(q4).toMatchObject({ periodEnd: '2026-06-30', sales: 90_007 * million, filing: year, otherFilings: [nine] });
  expect(q4?.growth).toBeCloseTo((90_007 / 76_441 - 1) * 100, 8);

  const differentReport = { ...priorNine, accn: q1.accession, filed: q1.filed };
  const conflicted = { ...priorNine, val: priorNineTotal + million };
  const noPriorQuarter = { ...priorNine, val: annual[1]!.val };
  for (const prior of [[differentReport], [priorNine, conflicted], [noPriorQuarter]]) {
    const changed = factsOf({ RevenueFromContractWithCustomerExcludingAssessedTax: [...annual, currentNine, ...prior] });
    expect(quarterlyPerformance(changed, quarters, false)[0]?.growth).toBeNull();
  }
  const separated = factsOf({
    RevenueFromContractWithCustomerExcludingAssessedTax: [...annual, currentNine, priorNine],
    IncomeLossFromDiscontinuedOperationsNetOfTax: [flow(year, '2026-06-30', million, '2025-07-01')],
  });
  expect(quarterlyPerformance(separated, quarters, false)[0]?.growth).toBeNull();
});

it('uses bank measures and withholds cash conversion and margin', () => {
  const date = '2026-12-31';
  const report = filing('0000000001-27-000001', '2027-02-21', '10-K');
  const balance = (end: string, val: number) => ({ ...flow(report, end, val), start: undefined });
  const [year] = annualPerformance(factsOf({
    Revenues: [flow(report, date, 100)],
    NetIncomeLoss: [flow(report, date, 20)],
    InterestIncomeExpenseNet: [flow(report, date, 50)],
    Assets: [balance('2025-12-31', 900), balance(date, 1_100)],
    Deposits: [balance(date, 650)],
    NetCashProvidedByUsedInOperatingActivities: [flow(report, date, 360)],
    PaymentsToAcquirePropertyPlantAndEquipment: [flow(report, date, 10)],
  }), true);
  expect(year).toMatchObject({ sales: null, netInterestIncome: 50, deposits: 650, returnOnAssets: 2, freeCash: null, grossMargin: null, cashConversion: null });
});

it('calculates specialist growth and claims on like-for-like periods in the same statement', () => {
  const date = '2026-12-31';
  const report = filing('0000000001-27-000001', '2027-02-21', '10-K');
  const [year] = annualPerformance(factsOf({
    Revenues: [flow(report, date, 100)],
    NetIncomeLoss: [flow(report, date, 20)],
    PremiumsEarnedNet: [flow(report, date, 80), flow(report, '2025-12-31', 64, '2025-01-01')],
    PolicyholderBenefitsAndClaimsIncurredNet: [flow(report, date, 40)],
    OperatingLeaseLeaseIncome: [flow(report, date, 9), flow(report, '2025-12-31', 8, '2025-01-01')],
  }), false);
  expect(year?.specialist).toEqual({ earnedPremiums: 80, premiumGrowth: 25, claimsRatio: 50, operatingLeaseIncome: 9, leaseGrowth: 12.5 });
});

it('keeps Realty Income’s reported lease total and growth separate from operating leases', () => {
  const year = filing('0000726728-26-000011', '2026-02-25', '10-K');
  const end = '2025-12-31';
  const row = (val: number) => flow(year, end, val, '2025-01-01');
  const [performance] = annualPerformance(factsOf({
    Revenues: [row(5_749_377_000)],
    LeaseIncome: [row(5_437_332_000), flow(year, '2024-12-31', 5_043_748_000, '2024-01-01')],
    OperatingLeaseVariableLeaseIncome: [row(18_200_000)],
  }), false);
  expect(performance?.specialist).toMatchObject({ totalLeaseIncome: 5_437_332_000, operatingLeaseIncome: null, leaseGrowth: null });
  expect(performance?.specialist?.totalLeaseGrowth).toBeCloseTo((5_437_332 / 5_043_748 - 1) * 100, 8);
});


it('preserves Western Digital’s consolidated figures and marks the Sandisk separation for valuation', () => {
  const period = '2025-06-27';
  const asOf = on(reportDay('WDC', period));
  const facts = COMPANY_FACTS.WDC!;
  const known = knownBy(facts, asOf);
  const years = annualPerformance(known, false);

  // Fiscal 2025, Note 3: combined net income includes $246m from discontinued operations.
  // The consolidated cash flow statement includes that business too.
  expect(years[0]).toMatchObject({
    periodEnd: period, sales: 9_520_000_000, profit: 1_889_000_000, freeCash: 1_279_000_000, discontinuedOperations: true,
  });
  expect(parseCompanyFacts(facts, asOf)).toMatchObject({ discontinuedOperations: true });
  expect(valuationHistory(known, years)?.years.at(-1)).toMatchObject({ periodEnd: period, discontinuedOperations: true });
  expect(parseCompanyFacts(facts, asOf - 86_400_000)?.discontinuedOperations).toBeUndefined();
});
