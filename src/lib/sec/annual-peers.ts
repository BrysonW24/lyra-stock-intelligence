import type { IndustryRow } from '@/lib/ingestion/size-rank';
import type { FundamentalsRow } from './read';
import { days } from './parse';
import type { PerformancePeriod } from './performance';

const OPERATING_MEASURES = {
  growth: 'Revenue growth', grossMargin: 'Gross margin', operatingMargin: 'Operating margin', cashConversion: 'Cash conversion',
} as const;
const BANK_MEASURES = { returnOnAssets: 'Return on average assets' } as const;

const INSURER_MEASURES = { premiumGrowth: 'Net premium growth', claimsRatio: 'Claims / net premiums' } as const;
const PROPERTY_MEASURES = { leaseGrowth: 'Operating lease income growth', totalLeaseGrowth: 'Total lease income growth' } as const;
type Measure = keyof typeof OPERATING_MEASURES | keyof typeof BANK_MEASURES | keyof typeof INSURER_MEASURES | keyof typeof PROPERTY_MEASURES;
const measureOf = (period: PerformancePeriod, key: Measure): number | null => {
  if (key === 'cashConversion' && period.discontinuedOperations) return null;
  if (key === 'premiumGrowth' || key === 'claimsRatio' || key === 'leaseGrowth' || key === 'totalLeaseGrowth') return period.specialist?.[key] ?? null;
  return period[key];
};
type Available = Extract<FundamentalsRow, { state: 'ok' }> & { annual: PerformancePeriod };
const MIN_PEERS = 3;
const INDUSTRY_AGE = 35;
const PERIOD_DISTANCE = 92;
const industryCode = (value: unknown) =>
  typeof value === 'string' && /^\d{3,4}$/.test(value) && Number(value) > 0 && Number(value) < 9900 ? value.padStart(4, '0') : null;

export interface AnnualPeers {
  industry: string;
  industryReadAt: string;
  /** Scanned names whose industry could not be matched to a current SEC record. */
  unclassified: string[];
  reports: { symbol: string; cik: number; periodEnd: string; readAt: string; filing: NonNullable<PerformancePeriod['filing']> }[];
  excluded: { symbols: string; reason: string }[];
  measures: { label: string; own: number | null; included: number; omitted: string[]; range: { median: number; low: number; high: number } | null }[];
}

export function annualPeers(own: Available, rows: readonly FundamentalsRow[], records: readonly IndustryRow[], today: string): AnnualPeers | null {
  const classified = new Map(records.filter(({ read_at, value }) => {
    const age = days(read_at.slice(0, 10), today);
    return age >= 0 && age <= INDUSTRY_AGE && Number.isInteger(value?.cik) && industryCode(value?.sic);
  }).map((row) => [row.symbol, row]));
  const target = classified.get(own.symbol);
  const sic = industryCode(target?.value?.sic);
  const industry = target?.value?.industry;
  if (!target || !sic || typeof industry !== 'string' || !industry || !own.annual.filing || own.cik !== target.value?.cik) return null;

  const unclassified: string[] = [];
  const groups = new Map<unknown, FundamentalsRow[]>();
  for (const row of rows) {
    if (row.symbol === own.symbol) continue;
    const entry = classified.get(row.symbol)?.value;
    if (!entry || (row.state === 'ok' && row.cik !== entry.cik)) {
      unclassified.push(row.symbol);
      continue;
    }
    if (industryCode(entry.sic) !== sic || entry.cik === own.cik) continue;
    groups.set(entry.cik, [...(groups.get(entry.cik) ?? []), row]);
  }

  const included: Available[] = [];
  const excluded: AnnualPeers['excluded'] = [];
  for (const group of groups.values()) {
    const read = group.filter((row): row is Available => row.state === 'ok' && Boolean(row.annual?.filing));
    const sameType = read.filter((row) => Boolean(row.figures.bank) === Boolean(own.figures.bank));
    const valid = sameType.filter(({ annual }) => Math.abs(days(annual.periodEnd, own.annual.periodEnd)) <= PERIOD_DISTANCE);
    const nearest = valid.sort((a, b) => Math.abs(days(a.annual.periodEnd, own.annual.periodEnd)) - Math.abs(days(b.annual.periodEnd, own.annual.periodEnd)))[0];
    if (nearest) included.push(nearest);
    else excluded.push({
      symbols: group.map(({ symbol }) => symbol).join(', '),
      reason: sameType.length ? 'Fiscal year ends more than 92 days apart' : read.length ? 'Different reporting measures' : 'Comparable annual filing unavailable',
    });
  }

  const code = Number(sic);
  const propertyMeasure = own.annual.specialist?.operatingLeaseIncome == null && own.annual.specialist?.totalLeaseIncome != null
    ? { totalLeaseGrowth: PROPERTY_MEASURES.totalLeaseGrowth }
    : { leaseGrowth: PROPERTY_MEASURES.leaseGrowth };
  const measures = own.figures.bank ? BANK_MEASURES
    : code >= 6300 && code < 6400 ? INSURER_MEASURES
    : code === 6798 ? propertyMeasure
    : OPERATING_MEASURES;
  return {
    industry, industryReadAt: target.read_at, unclassified, excluded,
    reports: included.map(({ symbol, cik, annual, readAt }) => ({ symbol, cik: cik!, periodEnd: annual.periodEnd, readAt, filing: annual.filing! })),
    measures: (Object.entries(measures) as [Measure, string][]).map(([key, label]) => {
      const values: number[] = [];
      const omitted: string[] = [];
      for (const row of included) {
        const value = measureOf(row.annual, key);
        if (value === null || !Number.isFinite(value)) omitted.push(row.symbol);
        else values.push(value);
      }
      values.sort((a, b) => a - b);
      const count = values.length;
      const center = Math.floor(count / 2);
      return {
        label, own: measureOf(own.annual, key), included: count, omitted,
        range: count >= MIN_PEERS
          ? { low: values[0]!, high: values[count - 1]!, median: count % 2 ? values[center]! : (values[center - 1]! + values[center]!) / 2 }
          : null,
      };
    }),
  };
}
