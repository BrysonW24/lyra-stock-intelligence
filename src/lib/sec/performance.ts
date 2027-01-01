import { longTermDebt, totalDebt } from './debt';
import { HISTORY_YEARS, type AccountsHistory } from './history';
import type { Filing } from './money';
import { CAPEX, CASH, DISCONTINUED_OPERATIONS, NET_INCOME, OPERATING_CASH, REVENUE, SHARES, annual, days, hasAnnualDiscontinuedOperations, type CompanyFacts, type FactRow } from './parse';
import { profitYears } from './profit-steps';
import { NINE_MONTH_DAYS, QUARTER_DAYS, YEAR_DAYS, rowsOf, within, type Quarter, type QuarterFigure, type Seen } from './quarters';

export interface PerformancePeriod {
  periodEnd: string;
  filing: Filing | null;
  /** Additional reports used for a quarterly subtraction. */
  otherFilings: Filing[];
  sales: number | null;
  growth: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  profit: number | null;
  freeCash: number | null;
  cashConversion: number | null;
  longTermDebt: number | null;
  deposits: number | null;
  netInterestIncome: number | null;
  returnOnAssets: number | null;
  discontinuedOperations?: true;
  /** Where a filing reports the matching underwriting or lease lines. */
  specialist?: {
    earnedPremiums: number | null;
    premiumGrowth: number | null;
    claimsRatio: number | null;
    operatingLeaseIncome: number | null;
    leaseGrowth: number | null;
    /** The broader filed lease total, kept separate from income specifically from operating leases. */
    totalLeaseIncome?: number;
    totalLeaseGrowth?: number | null;
  };
}

interface Statement extends Filing {
  periodEnd: string;
}

function amount(rows: readonly FactRow[]): number | null {
  const values = new Set(rows.map(({ val }) => val));
  const first = rows[0]?.val;
  return values.size === 1 && Number.isFinite(first) ? first! : null;
}

const duration = (row: FactRow) => row.start && row.end ? days(row.start, row.end) : NaN;

/** Null for a loss or zero denominator and for an overflow. A negative numerator is meaningful. */
export function percentage(top: number | null, bottom: number | null): number | null {
  if (top === null || bottom === null || bottom <= 0 || !Number.isFinite(bottom)) return null;
  const result = (top / bottom) * 100;
  return Number.isFinite(result) ? result : null;
}

function statementOf(facts: CompanyFacts, { accession, filed, form, periodEnd }: Statement) {
  const rows = (concept: string, unit = 'USD') => (facts.facts?.['us-gaap']?.[concept]?.units?.[unit] ?? []).filter(
    (row) => row.accn === accession && row.filed === filed && row.form === form,
  );
  const find = (concepts: readonly string[], inPeriod: (row: FactRow) => boolean, unit = 'USD') => {
    for (const concept of concepts) {
      const found = rows(concept, unit).filter(inPeriod);
      // A conflict within the preferred line is missing, even if a fallback tag also has a figure.
      if (found.length) return amount(found);
    }
    return null;
  };
  const flow = (concepts: readonly string[], start: string, end = periodEnd) => find(concepts, (row) => row.start === start && row.end === end);
  const balance = (concept: string, end = periodEnd) => find([concept], (row) => !row.start && row.end === end);
  const annual = (concepts: readonly string[], unit = 'USD') => find(concepts, (row) => row.end === periodEnd && annualLength(row), unit);
  return { rows, flow, balance, annual };
}

const annualLength = (row: FactRow) => duration(row) >= 330 && duration(row) <= 400;
const nearYearEarlier = (earlier: string, end: string) => days(earlier, end) >= 350 && days(earlier, end) <= 380;

/** Compare sales from one filing, using the same sales tag and equally long fiscal periods. */
function growthIn(statement: ReturnType<typeof statementOf>, start: string, end: string, sales: number | null, tags = REVENUE): number | null {
  if (sales === null || sales < 0) return null;
  const comparisons = new Set<number>();
  for (const tag of tags) {
    const rows = statement.rows(tag);
    if (amount(rows.filter((row) => row.start === start && row.end === end)) !== sales) continue;
    const prior = amount(rows.filter((row) => row.start && row.end && nearYearEarlier(row.start, start) && nearYearEarlier(row.end, end) && Math.abs(duration(row) - days(start, end)) <= 8));
    if (prior !== null && prior > 0) comparisons.add(prior);
  }
  if (comparisons.size !== 1) return null;
  const before = [...comparisons][0]!;
  return percentage(sales - before, before);
}

// Some full cash-flow statements use the continuing-operations tag (Microsoft in 2016 and 2017).
// Do not use that tag against consolidated income when the same statement identifies a discontinued business.
function operatingCash(statement: ReturnType<typeof statementOf>, start: string) {
  const total = statement.flow([OPERATING_CASH[0]!], start);
  if (total !== null) return total;
  const discontinued = DISCONTINUED_OPERATIONS.some((tag) => (statement.flow([tag], start) ?? 0) !== 0);
  return discontinued ? null : statement.flow(OPERATING_CASH.slice(1), start);
}

const freeCashFrom = (cash: number | null, capex: number | null) => cash === null || capex === null || capex < 0 ? null : cash - capex;
const filingOf = ({ accession, filed, form }: Filing): Filing => ({ accession, filed, form });


function specialistFigures(report: ReturnType<typeof statementOf>, start: string, end: string): PerformancePeriod['specialist'] {
  const earnedPremiums = report.flow(['PremiumsEarnedNet'], start);
  const claims = report.flow(['PolicyholderBenefitsAndClaimsIncurredNet'], start);
  const operatingLeaseIncome = report.flow(['OperatingLeaseLeaseIncome'], start);
  const totalLeaseIncome = report.flow(['LeaseIncome'], start);
  const claimsRatio = percentage(claims, earnedPremiums);
  if (earnedPremiums === null && operatingLeaseIncome === null && totalLeaseIncome === null) return undefined;
  return {
    earnedPremiums, claimsRatio, operatingLeaseIncome,
    premiumGrowth: growthIn(report, start, end, earnedPremiums, ['PremiumsEarnedNet']),
    leaseGrowth: growthIn(report, start, end, operatingLeaseIncome, ['OperatingLeaseLeaseIncome']),
    ...(totalLeaseIncome === null ? {} : {
      totalLeaseIncome, totalLeaseGrowth: growthIn(report, start, end, totalLeaseIncome, ['LeaseIncome']),
    }),
  };
}

export function annualPerformance(facts: CompanyFacts, bank: boolean): PerformancePeriod[] {
  return profitYears(facts, HISTORY_YEARS).map(({ periodEnd, sales, gross, operating, profit, filing }) => {
    const anchor = bank && !filing?.accession ? NET_INCOME.flatMap((tag) => annual(facts, tag)).find((point) => point.end === periodEnd && point.accn) : null;
    const source = filing?.accession ? { ...filing, accession: filing.accession }
      : anchor?.accn ? { accession: anchor.accn, filed: anchor.filed, form: anchor.form } : null;
    const report = source && statementOf(facts, { ...source, periodEnd });
    const starts = new Set(
      report ? [...REVENUE, ...NET_INCOME].flatMap((tag) => report.rows(tag)).flatMap((row) => row.start && row.end === periodEnd && annualLength(row) ? [row.start] : []) : [],
    );
    const start = starts.size === 1 ? [...starts][0]! : null;
    const freeCash = report && start && !bank ? freeCashFrom(operatingCash(report, start), report.flow(CAPEX, start)) : null;
    const assets = report && report.balance('Assets');
    const previousAssets = report && start ? report.balance('Assets', new Date(Date.parse(start) - 86_400_000).toISOString().slice(0, 10)) : null;
    const averageAssets = assets !== null && assets > 0 && previousAssets !== null && previousAssets > 0 ? (assets + previousAssets) / 2 : null;
    const specialist = !bank && report && start ? specialistFigures(report, start, periodEnd) : undefined;
    return {
      ...(specialist ? { specialist } : {}),
      ...(hasAnnualDiscontinuedOperations(facts, periodEnd) ? { discontinuedOperations: true } : {}),
      periodEnd, filing: source, otherFilings: [], sales: bank ? null : sales, profit: anchor?.val ?? profit,
      growth: !bank && start && report ? growthIn(report, start, periodEnd, sales) : null,
      grossMargin: bank ? null : percentage(gross, sales),
      operatingMargin: bank ? null : percentage(operating, sales),
      freeCash, cashConversion: percentage(freeCash, profit),
      longTermDebt: report && !bank ? longTermDebt((tag) => report.balance(tag))?.amount ?? null : null,
      deposits: bank && report ? report.balance('Deposits') : null,
      netInterestIncome: bank && report && start ? report.flow(['InterestIncomeExpenseNet'], start) : null,
      returnOnAssets: bank ? percentage(anchor?.val ?? profit, averageAssets) : null,
    };
  });
}

const newest = (figure: QuarterFigure | null) => figure?.revisions?.at(-1) ?? figure;

function onePeriod(rows: Seen[]): Seen | undefined {
  const [first] = rows;
  return first && rows.every(({ start, end, val }) => start === first.start && end === first.end && val === first.val) ? first : undefined;
}

/** For a derived Q4, take both years from one 10-K and both nine-month totals from one 10-Q. */
function fourthQuarterGrowth(facts: CompanyFacts, { periodStart, periodEnd }: Quarter, sales: NonNullable<ReturnType<typeof newest>>): number | null {
  if (!sales.derivedFrom || sales.value === null || sales.value < 0 || hasAnnualDiscontinuedOperations(facts, periodEnd)) return null;
  const { yearAccession, nineMonthsAccession } = sales.derivedFrom;
  const comparatives = new Set<number>();
  for (const tag of REVENUE) {
    const rows = rowsOf(facts, tag);
    const years = rows.filter((row) => row.accession === yearAccession && within(duration(row), YEAR_DAYS));
    const months = rows.filter((row) => row.accession === nineMonthsAccession && within(duration(row), NINE_MONTH_DAYS));
    const year = onePeriod(years.filter(({ end }) => end === periodEnd));
    if (!year) continue;
    const nine = onePeriod(months.filter(({ start, end }) => start === year.start && days(end, periodStart) === 1));
    if (!nine || nine.filed > year.filed || nine.val < 0 || year.val - nine.val !== sales.value) continue;
    const priorYear = onePeriod(years.filter(({ start, end }) => nearYearEarlier(start, year.start) && nearYearEarlier(end, year.end)));
    if (!priorYear || hasAnnualDiscontinuedOperations(facts, priorYear.end)) continue;
    const priorNine = onePeriod(months.filter(({ start, end }) => start === priorYear.start && nearYearEarlier(end, nine.end) &&
      within(days(end, priorYear.end), QUARTER_DAYS) && Math.abs(days(end, priorYear.end) - days(nine.end, year.end)) <= 8));
    if (priorNine && priorNine.val >= 0 && priorYear.val > priorNine.val) comparatives.add(priorYear.val - priorNine.val);
  }
  if (comparatives.size !== 1) return null;
  const before = [...comparatives][0]!;
  return percentage(sales.value - before, before);
}

const yearToDate = (report: ReturnType<typeof statementOf>, end: string) => {
  const rowsFor = (tag: string) => report.rows(tag).filter((row) => row.start && row.end === end && duration(row) >= 80 && duration(row) <= 400);
  const rows = OPERATING_CASH.map(rowsFor).find((each) => each.length) ?? [];
  const starts = new Set(rows.map((row) => row.start!));
  return starts.size === 1 ? [...starts][0]! : null;
};

function quarterCash(
  facts: CompanyFacts, report: ReturnType<typeof statementOf>, quarter: Quarter, source: Filing, previous: Quarter | undefined,
): { freeCash: number | null; previousFiling: Filing | null } {
  const { periodStart, periodEnd } = quarter;
  const start = yearToDate(report, periodEnd);
  if (!start || start > periodStart) return { freeCash: null, previousFiling: null };
  const cash = operatingCash(report, start);
  const capex = report.flow(CAPEX, start);
  const cumulative = freeCashFrom(cash, capex);
  if (start === periodStart || cumulative === null) return { freeCash: cumulative, previousFiling: null };

  const prior = previous?.sales ?? previous?.netIncome;
  // Use the previous quarter's own filing and the same fiscal-year start. If a later filing recasts either quarter,
  // the original prior-year-to-date balance may no longer be on the same basis.
  if (!previous || !prior || prior.derivedFrom || prior.revisions?.some((revision) => revision.filed <= source.filed) ||
      days(previous.periodEnd, periodStart) !== 1 || prior.filed > source.filed || /\/A$/.test(source.form)) {
    return { freeCash: null, previousFiling: null };
  }
  const previousReport = statementOf(facts, { ...prior, periodEnd: previous.periodEnd });
  const priorCash = operatingCash(previousReport, start);
  const priorCapex = previousReport.flow(CAPEX, start);
  if (priorCash === null || priorCapex === null || priorCapex < 0 || capex! < priorCapex) return { freeCash: null, previousFiling: null };
  return { freeCash: cumulative - (priorCash - priorCapex), previousFiling: filingOf(prior) };
}

/** Latest income figures side by side. Ratios require a shared filing and, for a derived Q4, the same set of filings. */
export function quarterlyPerformance(facts: CompanyFacts, quarters: readonly Quarter[], bank: boolean): PerformancePeriod[] {
  return quarters.map<PerformancePeriod>((quarter, index) => {
    const { periodEnd, periodStart } = quarter;
    const sales = newest(quarter.sales);
    const profit = newest(quarter.netIncome);
    const source = sales ?? profit ?? newest(quarter.operatingProfit) ?? newest(quarter.grossProfit);
    const report = source && statementOf(facts, { ...source, periodEnd });
    const same = (figure: QuarterFigure | null) => {
      const one = newest(figure);
      return one && one.accession === source?.accession && one.derivedFrom?.yearAccession === source?.derivedFrom?.yearAccession &&
        one.derivedFrom?.nineMonthsAccession === source?.derivedFrom?.nineMonthsAccession ? one.value : null;
    };
    const fromPeriod = (tags: readonly string[], figure: QuarterFigure | null) =>
      source?.derivedFrom ? same(figure) : report?.flow(tags, periodStart) ?? same(figure);
    const netIncome = fromPeriod(NET_INCOME, quarter.netIncome);
    const original = source && source.accession === (quarter.sales ?? quarter.netIncome)?.accession;
    const { freeCash, previousFiling } = !bank && report && source && original
      ? quarterCash(facts, report, quarter, source, quarters[index - 1]) : { freeCash: null, previousFiling: null };
    // Fourth-quarter income is itself a subtraction even when cash flow is not shown.
    const nineMonths = source?.derivedFrom?.nineMonthsAccession;
    const months = nineMonths && [...REVENUE, ...NET_INCOME].flatMap((tag) => facts.facts?.['us-gaap']?.[tag]?.units?.USD ?? [])
      .find((row) => row.accn === nineMonths && row.filed && row.form && row.filed <= source.filed);
    const otherFilings = previousFiling ? [previousFiling] : [];
    if (months && months.filed && months.form && previousFiling?.accession !== nineMonths) {
      otherFilings.push({ accession: nineMonths, filed: months.filed, form: months.form });
    }
    const specialist = !bank && report && !source?.derivedFrom ? specialistFigures(report, periodStart, periodEnd) : undefined;
    const growth = !bank && report && sales
      ? sales.derivedFrom ? fourthQuarterGrowth(facts, quarter, sales) : growthIn(report, periodStart, periodEnd, sales.value)
      : null;
    return {
      ...(specialist ? { specialist } : {}),
      ...(report && DISCONTINUED_OPERATIONS.some((tag) => (report.flow([tag], periodStart) ?? 0) !== 0 ||
        (source?.derivedFrom && (report.annual([tag]) ?? 0) !== 0)) ? { discontinuedOperations: true } : {}),
      periodEnd, filing: source && filingOf(source), otherFilings,
      sales: bank ? null : sales?.value ?? null, profit: netIncome,
      growth,
      grossMargin: bank ? null : percentage(fromPeriod(['GrossProfit'], quarter.grossProfit), sales?.value ?? null),
      operatingMargin: bank ? null : percentage(fromPeriod(['OperatingIncomeLoss'], quarter.operatingProfit), sales?.value ?? null),
      freeCash, cashConversion: percentage(freeCash, netIncome),
      longTermDebt: report && !bank ? longTermDebt((tag) => report.balance(tag))?.amount ?? null : null,
      deposits: report && bank ? report.balance('Deposits') : null,
      netInterestIncome: bank && report && !source?.derivedFrom ? report.flow(['InterestIncomeExpenseNet'], periodStart) : null,
      returnOnAssets: null,
    };
  }).reverse();
}


/** Valuation inputs use the same statements as reporting history. Missing values are preserved. */
export function valuationHistory(facts: CompanyFacts, periods: readonly PerformancePeriod[]): AccountsHistory | null {
  const newest = periods[0];
  if (!newest?.filing) return null;
  const { filed, form } = newest.filing;
  const balance = statementOf(facts, { ...newest.filing, periodEnd: newest.periodEnd }).balance;
  return {
    filed, form,
    cash: balance(CASH[0]!),
    debt: totalDebt((tag) => balance(tag)),
    years: [...periods].reverse().map(({ periodEnd, sales, grossMargin, profit, freeCash, filing, discontinuedOperations }) => {
      const statement = filing && statementOf(facts, { ...filing, periodEnd });
      const shares = statement?.annual(SHARES, 'shares') ?? null;
      return {
        ...(filing ? { filing } : {}),
        ...(discontinuedOperations ? { discontinuedOperations } : {}),
        periodEnd, sales, grossProfit: grossMargin === null || sales === null ? null : grossMargin / 100 * sales,
        netIncome: profit, freeCash, stockPay: statement?.annual(['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense']) ?? null,
        dilutedShares: shares !== null && shares > 0 ? shares : null,
        sharesFiled: shares !== null && shares > 0 ? filing!.filed : null,
      };
    }),
  };
}
