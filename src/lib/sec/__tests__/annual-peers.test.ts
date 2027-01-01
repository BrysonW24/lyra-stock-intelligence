import { expect, it } from 'vitest';
import type { IndustryRow } from '@/lib/ingestion/size-rank';
import { annualPeers } from '../annual-peers';
import type { PerformancePeriod } from '../performance';

const period = (input: Partial<PerformancePeriod> = {}): PerformancePeriod => ({
  periodEnd: '2026-06-30', filing: { accession: '0000000001-26-000001', form: '10-K', filed: '2026-07-24' },
  otherFilings: [], sales: 1200, growth: 12, grossMargin: 63, operatingMargin: 24, profit: 200, freeCash: 90,
  cashConversion: 45, longTermDebt: 40, deposits: null, netInterestIncome: null, returnOnAssets: null, ...input,
});
const reading = (symbol: string, cik: number, input: Partial<PerformancePeriod> = {}) => {
  const annual = period(input);
  return {
    symbol, cik, state: 'ok' as const, name: symbol, annual, readAt: '2026-12-30T12:00:00Z',
    figures: {
      periodEnd: annual.periodEnd, form: '10-K', filed: '2026-07-24', revenue: 1200, revenueGrowth: 12,
      grossMargin: 63, operatingMargin: 24, netIncome: 200, freeCashFlow: 90, longTermDebt: 40, cash: 40,
    },
  };
};
const industry = (symbol: string, cik: number, sic = '7372', read_at = '2026-12-30T00:00:00Z'): IndustryRow =>
  ({ symbol, value: { cik, sic, industry: 'Software' }, read_at });

it('uses SEC industry, one filing per company and comparable fiscal years, and names exclusions per measure', () => {
  const own = reading('OWN', 1);
  const rows = [
    own, reading('OWN.B', 1), reading('A', 2, { growth: -9 }), reading('A.B', 2, { growth: 50 }),
    reading('B', 3, { growth: 5, discontinuedOperations: true }), reading('C', 4, { growth: 13 }),
    reading('D', 5, { periodEnd: '2025-12-31' }), reading('OTHER', 6),
    { symbol: 'FAIL', name: 'FAIL', state: 'failed' as const }, reading('REUSED', 9),
  ];
  const records = [
    industry('OWN', 1), industry('OWN.B', 1), industry('A', 2), industry('A.B', 2), industry('B', 3), industry('C', 4),
    industry('D', 5), industry('OTHER', 6, '3571'), industry('FAIL', 7), industry('REUSED', 8),
  ];
  const view = annualPeers(own, rows, records, '2026-12-31');
  expect(view?.reports.map(({ symbol }) => symbol)).toEqual(['A', 'B', 'C']);
  expect(view?.measures.find(({ label }) => label === 'Revenue growth')).toMatchObject({ own: 12, included: 3, range: { low: -9, median: 5, high: 13 } });
  expect(view?.measures.find(({ label }) => label === 'Cash conversion')).toMatchObject({ included: 2, omitted: ['B'], range: null });
  expect(view?.excluded).toEqual([
    { symbols: 'D', reason: 'Fiscal year ends more than 92 days apart' },
    { symbols: 'FAIL', reason: 'Comparable annual filing unavailable' },
  ]);
  expect(view?.unclassified).toEqual(['REUSED']);
  expect(annualPeers(own, rows, [industry('OWN', 1, '7372', '2026-01-01T10:00:00Z')], '2026-12-31')).toBeNull();
});

it('compares a reported lease total only with peer totals', () => {
  const result = { earnedPremiums: null, premiumGrowth: null, claimsRatio: null, operatingLeaseIncome: null, leaseGrowth: null };
  const total = (growth: number) => ({ specialist: { ...result, totalLeaseIncome: 70, totalLeaseGrowth: growth } });
  const own = reading('OWN', 1, total(8));
  const rows = [
    own, reading('A', 2, total(3)), reading('B', 3, total(5)), reading('C', 4, total(8)),
    reading('D', 5, { specialist: { ...result, operatingLeaseIncome: 100, leaseGrowth: -50 } }),
  ];
  const records = rows.map(({ symbol, cik }) => industry(symbol, cik, '6798'));
  expect(annualPeers(own, rows, records, '2026-12-31')?.measures).toEqual([
    { label: 'Total lease income growth', own: 8, included: 3, omitted: ['D'], range: { low: 3, median: 5, high: 8 } },
  ]);
});
