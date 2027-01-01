import { Sentences } from '@/components/Sentences';
import { OpeningRow } from '@/components/ScreenKitForms';
import { edgarFilingUrl } from '@/lib/investor-filings';
import { writtenDay } from '@/lib/local-day';
import type { ReportedYear } from '@/lib/sec/first-reported';
import type { Filing } from '@/lib/sec/money';
import { performanceEvidence } from '@/lib/sec/performance-evidence';
import type { PerformancePeriod } from '@/lib/sec/performance';
import type { CompanyQuarters } from '@/lib/sec/read';
import { moneyWords } from './money-words';
import { firstNewestHref } from './first-newest-href';

const COMMON = [
  ['sales', 'Revenue'], ['growth', 'Revenue growth, year on year'], ['grossMargin', 'Gross margin'],
  ['operatingMargin', 'Operating margin'], ['profit', 'Net income'], ['freeCash', 'Free cash flow'],
  ['cashConversion', 'Cash conversion'], ['longTermDebt', 'Long-term debt'],
] as const;
const BANK = [['netInterestIncome', 'Net interest income'], ['profit', 'Net income'], ['deposits', 'Deposits'], ['returnOnAssets', 'Return on average assets']] as const;
const LEASES = [['operatingLeaseIncome', 'leaseGrowth', 'Operating lease income'], ['totalLeaseIncome', 'totalLeaseGrowth', 'Total lease income']] as const;
type Measure = { [K in keyof PerformancePeriod]-?: PerformancePeriod[K] extends number | null ? K : never }[keyof PerformancePeriod];
const RATIOS = new Set<keyof PerformancePeriod>(['growth', 'grossMargin', 'operatingMargin', 'cashConversion', 'returnOnAssets']);
const optionalRate = (value: number | null | undefined) => value == null ? 'Unavailable' : `${value.toFixed(1)}%`;
const signedMoney = (value: number) => `${value < 0 ? '-' : ''}${moneyWords(value)}`;
const valueWords = (key: Measure, value: number | null) =>
  value === null ? 'Unavailable' : RATIOS.has(key) ? `${value.toFixed(1)}%` : signedMoney(value);

function Report({ filing, cik }: { filing: Filing; cik: number | null }) {
  const href = edgarFilingUrl(cik === null ? null : String(cik), filing.accession);
  const label = `${filing.form} filed ${writtenDay(filing.filed)}`;
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-info underline underline-offset-2">{label}</a> : <span>{label}</span>;
}

function Periods({ rows, span, bank, cik }: { rows: PerformancePeriod[]; span: 'Quarter' | 'Year'; bank: boolean; cik: number | null }) {
  const insurer = rows.some((row) => row.specialist?.earnedPremiums != null);
  const leases = LEASES.filter(([income]) => rows.some((row) => row.specialist?.[income] != null));
  const measures = bank ? BANK.filter(([key]) => span === 'Year' || key !== 'returnOnAssets')
    : insurer ? COMMON.filter(([key]) => key === 'profit' || key === 'longTermDebt')
    : COMMON;
  return (
    <section aria-label={span === 'Year' ? 'Annual history' : 'Quarterly history'} className="grid gap-2">
      <h4 className="text-sub font-semibold text-ink">{span === 'Year' ? 'Annual history' : 'Quarterly history'}</h4>
      {rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((period) => (
            <article key={period.periodEnd} className="min-w-0 rounded-panel border border-line p-3">
              <h5 className="text-sub font-semibold text-ink">{span} to {writtenDay(period.periodEnd)}</h5>
              <dl className="mt-2 grid gap-1.5 text-small">
                {measures.map(([key, title]) => (
                  <div key={key} className="flex flex-wrap justify-between gap-x-2">
                    <dt className="text-ink-2">{title}</dt>
                    <dd className="text-right tabular-nums text-ink">{valueWords(key, period[key])}</dd>
                  </div>
                ))}
                {insurer ? (
                  <>
                    <div className="flex flex-wrap justify-between gap-x-2"><dt>Net premiums earned</dt><dd className="tabular-nums">{period.specialist?.earnedPremiums == null ? 'Unavailable' : moneyWords(period.specialist.earnedPremiums)}</dd></div>
                    <div className="flex flex-wrap justify-between gap-x-2"><dt>Net premium growth</dt><dd className="tabular-nums">{optionalRate(period.specialist?.premiumGrowth)}</dd></div>
                    <div className="flex flex-wrap justify-between gap-x-2"><dt>Claims / net premiums</dt><dd className="tabular-nums">{optionalRate(period.specialist?.claimsRatio)}</dd></div>
                  </>
                ) : null}
                {leases.flatMap(([income, growth, label]) => {
                  const amount = period.specialist?.[income];
                  return [
                    <div key={income} className="flex flex-wrap justify-between gap-x-2"><dt>{label}</dt><dd className="tabular-nums">{amount == null ? 'Unavailable' : signedMoney(amount)}</dd></div>,
                    <div key={growth} className="flex flex-wrap justify-between gap-x-2"><dt>{label} growth</dt><dd className="tabular-nums">{optionalRate(period.specialist?.[growth])}</dd></div>,
                  ];
                })}
              </dl>
              {period.discontinuedOperations ? <p className="mt-2 text-small text-ink-3"><Sentences plain headline="SEC filings identify discontinued operations for this period." lines={["Net income is consolidated."]} /></p> : null}
              <p className="mt-2 flex flex-wrap gap-x-2 text-small text-ink-3">
                {period.filing ? [period.filing, ...period.otherFilings].map((filing) => <Report key={filing.accession} filing={filing} cik={cik} />) : 'Filing unavailable'}
              </p>
            </article>
          ))}
        </div>
      ) : <p className="text-small text-ink-3">Data unavailable for this period type.</p>}
    </section>
  );
}

export function AccountsPerformance({ performance, reported, symbol, cik, accountLinks = true }: {
  performance: NonNullable<CompanyQuarters['performance']>;
  reported?: ReportedYear[];
  symbol: string;
  cik: number | null;
  accountLinks?: boolean;
}) {
  const { years, quarters, bank, readAt } = performance;
  const evidence = bank || years.some((year) => year.specialist?.earnedPremiums != null) ? null : performanceEvidence(years);
  const changes = reported?.flatMap(({ periodEnd, first, newest }) => {
    if (!first?.filing || !newest.filing || first.filing.accession === newest.filing.accession) return [];
    const changed = ([['sales', 'Revenue'], ['gross', 'Gross profit'], ['operating', 'Operating profit'], ['profit', 'Net income']] as const)
      .filter(([key]) => first[key] !== null && newest[key] !== null && first[key] !== newest[key]);
    if (!changed.length) return [];
    return [{ periodEnd, first, newest, changed }];
  }) ?? [];
  return (
    <OpeningRow name="Compare reporting periods" second={`${quarters.length} quarters and ${years.length} years`}>
      <div className="grid gap-4">
        <p className="text-small text-ink-3">SEC EDGAR, read {writtenDay(readAt.slice(0, 10))} · US dollars</p>
        {evidence ? (
          <section aria-label="Evidence of improvement" className="grid gap-2 text-small text-ink-2">
            <h4 className="text-sub font-semibold text-ink">Is operating performance improving?</h4>
            {(['supports', 'challenges'] as const).map((side) => (
              <div key={side}>
                <p className="font-semibold text-ink">{side === 'supports' ? 'Supports the case' : 'Challenges the case'}</p>
                {evidence[side].length ? (
                  <ul>{evidence[side].map(({ label, value, previous }) => <li key={label}>{label} · {value}{previous ? ` · Previously ${previous}` : null}</li>)}</ul>
                ) : <p>No evidence on this side in the comparable figures.</p>}
              </div>
            ))}
            <p>Annual periods to {writtenDay(evidence.periodEnd)}{evidence.previousEnd ? ` and ${writtenDay(evidence.previousEnd)}` : ''}. Filings are listed below.</p>
          </section>
        ) : null}
        <Periods rows={quarters} span="Quarter" bank={bank} cik={cik} />
        <Periods rows={years} span="Year" bank={bank} cik={cik} />
        {bank ? <p className="text-small text-ink-3"><Sentences plain headline="Return on assets divides annual net income by average opening and closing assets." lines={["Bank deposits are shown separately from other borrowings."]} /></p> : (
          <p className="text-small text-ink-3"><Sentences plain headline="Cash conversion is free cash flow divided by positive net income." lines={["Free cash flow is operating cash less capital spending classified as investing cash flow.", "When cash flow or fourth-quarter growth uses cumulative figures, both filings are listed."]} /></p>
        )}
        {changes.length ? (
          <details className="text-small text-ink-2">
            <summary>Annual figures changed in later filings</summary>
            <ul className="mt-2 grid gap-3">
              {changes.map(({ periodEnd, first, newest, changed }) => (
                <li key={periodEnd}>
                  <p className="font-semibold">Year to {writtenDay(periodEnd)}</p>
                  {changed.map(([key, label]) => <p key={key}>{label} · First {signedMoney(first[key]!)} · Latest {signedMoney(newest[key]!)}</p>)}
                  <p className="flex flex-wrap gap-x-2">
                    {[first.filing!, newest.filing!].map((filing) => filing.accession
                      ? <Report key={filing.accession} cik={cik} filing={{ ...filing, accession: filing.accession }} />
                      : <span key={filing.filed}>{filing.form} filed {writtenDay(filing.filed)}</span>)}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {accountLinks ? <a className="text-small text-blue-info underline underline-offset-2" href={`/tickers/${encodeURIComponent(symbol)}/evidence`}>See coverage across all nine research factors</a> : null}
        {accountLinks && quarters.length ? <a className="text-small text-blue-info underline underline-offset-2" href={firstNewestHref(symbol)}>See quarterly figures as first reported and revised</a> : null}
      </div>
    </OpeningRow>
  );
}
