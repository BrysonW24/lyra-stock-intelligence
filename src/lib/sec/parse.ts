/**
 * One company's latest annual figures out of SEC EDGAR "company facts" - pure.
 *
 * Every figure comes from the same fiscal year: the newest one the company has filed revenue for (net
 * income when it files none). A figure the filing does not carry for that year is null, never carried
 * over from another year and never zero. Only US-dollar facts under US accounting rules are read, so a
 * company that reports in another currency or standard gives no figures rather than converted ones.
 *
 * The dating rules follow workers/emerging_winner/edgar_source.py: periods are keyed by their END
 * date (a filing's `fy` is the filing's year, also on the older periods it restates), a flow must
 * cover about a year, and the latest filing of a period wins.
 */

import { longTermDebt } from './debt';

export interface FactRow {
  start?: string;
  end?: string;
  val?: number;
  filed?: string;
  form?: string;
  fp?: string;
  /** The filing's own number at SEC. */
  accn?: string;
}

export interface CompanyFacts {
  facts?: Record<string, Record<string, { units?: Record<string, FactRow[]> }>>;
}

/** Money in US dollars; growth and margins in percent. */
export interface AnnualFigures {
  /** The fiscal year's last day, YYYY-MM-DD. */
  periodEnd: string;
  /** The day the annual report carrying these figures was filed. */
  filed: string;
  form: string;
  revenue: number | null;
  revenueGrowth: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  /** Available only for a direct numerator and revenue from the identical annual filing and period. */
  marginFiling?: { accession: string; periodEnd: string; filed: string; gross?: number; operating?: number };
  /**
   * The whole company's, a part it sold that year included. Sales leave that part out, so never divide this by `revenue`:
   * US$246M of Western Digital's 1,889M in 2025 came from the part that left.
   */
  netIncome: number | null;
  freeCashFlow: number | null;
  cash: number | null;
  /** The part due within a year included. Null when the filings give none, or only a part of it (`./debt`). */
  longTermDebt: number | null;
  /**
   * Change in the average diluted share count on the year before, in percent, as the newest report restates both (so a
   * split does not read as new shares). Left out when either year is missing, and on readings kept from before it was read.
   */
  sharesGrowth?: number;
  /** The annual filings report income or cash from discontinued operations for this period. */
  discontinuedOperations?: true;
  /** True for a bank: it pays interest on customers' deposits, and holds more of them than its sales for a year. Left out for every other company. */
  bank?: true;
}

const ANNUAL_FORMS = new Set(['10-K', '10-K/A', '10-KT', '20-F', '20-F/A', '40-F', '40-F/A']);
const DAY_MS = 86_400_000;
/** The next annual report is due well within this; older figures are history, not the latest. */
export const MAX_AGE_DAYS = 550;

/**
 * A company can file a part of its sales under one of these and the total under another, and which is which
 * differs: Affirm's contract sales are a third of its Revenues, NetApp's Revenues leave out a part of its
 * contract sales. So for one period the largest is the total, whatever its tag (`totalSales`).
 */
export const REVENUE = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet'];
export const COST = ['CostOfRevenue', 'CostOfGoodsAndServicesSold'];
export const NET_INCOME = ['NetIncomeLoss', 'ProfitLoss'];
export const OPERATING_CASH = ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'];
/**
 * What was paid for property and equipment in the investing part of the cash flow statement, for every company alike.
 * Some print another figure of their own, which is not read: Oracle a lower "net cash outlay" (US$47.7bn
 * against 55.7bn in 2026), Intel a second line under financing (US$1.2bn in 2024).
 */
export const CAPEX = ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'];
export const DISCONTINUED_OPERATIONS = [
  'IncomeLossFromDiscontinuedOperationsNetOfTaxAttributableToReportingEntity',
  'IncomeLossFromDiscontinuedOperationsNetOfTax',
  'NetCashProvidedByUsedInOperatingActivitiesDiscontinuedOperations',
  'CashProvidedByUsedInOperatingActivitiesDiscontinuedOperations',
];
export const SHARES = ['WeightedAverageNumberOfDilutedSharesOutstanding'];
export const CASH = ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'];

export interface Point {
  end: string;
  filed: string;
  form: string;
  val: number;
  /** The filing's own number at SEC, where the file gives one. */
  accn?: string;
}

export const days = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/**
 * The file as it stood at `nowMs`: a row filed later was not known yet. The latest filing of a year wins, so without this
 * an amendment filed in May would be in a view of March.
 */
export function knownBy(facts: CompanyFacts, nowMs: number): CompanyFacts {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const filedBy = (units: Record<string, FactRow[]> = {}) =>
    Object.fromEntries(Object.entries(units).map(([unit, rows]) => [unit, rows.filter((row) => !row.filed || row.filed <= day)] as const));
  const concepts = Object.entries(facts.facts?.['us-gaap'] ?? {}).map(([concept, { units }]) => [concept, { units: filedBy(units) }] as const);
  return { facts: { ...facts.facts, 'us-gaap': Object.fromEntries(concepts) } };
}

/** A concept's annual points, one per period end, oldest first. */
export function annual(facts: CompanyFacts, concept: string, unit = 'USD'): Point[] {
  const byEnd = new Map<string, Point>();
  const conflicted = new Set<string>();
  for (const row of facts.facts?.['us-gaap']?.[concept]?.units?.[unit] ?? []) {
    const { start, end, val, filed = '', form = '', accn } = row;
    if (!ANNUAL_FORMS.has(form) || row.fp !== 'FY' || !end || typeof val !== 'number' || !Number.isFinite(val)) continue;
    if (start) {
      const length = days(start, end);
      if (!(length >= 330 && length <= 400)) continue;
    }
    const kept = byEnd.get(end);
    // Keep the winning date and form rank even in a dispute. Otherwise a late-arriving
    // older row can silently replace a newer filing with conflicting amounts.
    const amended = form.endsWith('/A');
    if (!kept || filed > kept.filed || (filed === kept.filed && amended && !kept.form.endsWith('/A'))) {
      byEnd.set(end, { end, filed, form, val, ...(accn ? { accn } : {}) });
      conflicted.delete(end);
    } else if (filed === kept.filed && amended === kept.form.endsWith('/A') && val !== kept.val) {
      conflicted.add(end);
    }
  }
  return [...byEnd.values()].filter((point) => !conflicted.has(point.end)).sort((a, b) => a.end.localeCompare(b.end));
}

/** The concept that reaches the newest period - issuers move between tags; ties go to list order. */
function freshest(facts: CompanyFacts, concepts: string[]): Point[] {
  let best: Point[] = [];
  for (const concept of concepts) {
    const series = annual(facts, concept);
    if (series.length && (!best.length || series[series.length - 1]!.end > best[best.length - 1]!.end)) best = series;
  }
  return best;
}

/**
 * True when `own` is only a part of `other`: the newest annual report that gives both for one year, however long ago, gives
 * `other` more. The newest one decides, so two tags that have since come to the same figure are both the total.
 */
export function isPart(facts: CompanyFacts, own: string, other: string): boolean {
  const years = (concept: string) =>
    (facts.facts?.['us-gaap']?.[concept]?.units?.USD ?? []).filter((row) => row.start && row.end && ANNUAL_FORMS.has(row.form ?? '') && days(row.start, row.end) >= 330 && typeof row.val === 'number');
  const id = (row: FactRow) => `${row.filed}|${row.end}|${row.form}|${row.start}`;
  const mine = new Map(years(own).map((row) => [id(row), row.val!]));
  const newest = years(other).filter((row) => mine.has(id(row))).sort((a, b) => id(a).localeCompare(id(b))).at(-1);
  return newest !== undefined && newest.val! > mine.get(id(newest))!;
}

/** First select the latest report for this end across all sales tags. An amendment
 * outranks the original on the same day, just as it does within one tag in annual(). */
export function latestSalesRows(points: Array<Point | undefined>): Array<Point | null> {
  const latest = points.reduce((day, point) => (point && point.filed > day ? point.filed : day), '');
  const amended = points.some((point) => point?.filed === latest && point.form.endsWith('/A'));
  return points.map((point) => point && point.filed === latest && (!amended || point.form.endsWith('/A')) ? point : null);
}

/** The newest total and its comparison year. A restatement can move the total to
 * another tag and lower it. Compare sizes only after selecting the report. */
function totalSales(facts: CompanyFacts): Point[] {
  const series = REVENUE.map((concept) => annual(facts, concept));
  const newest = series.flat().map((point) => point.end).sort().at(-1);
  if (!newest) return [];
  const totalAt = (end: string) => {
    const rows = latestSalesRows(series.map((tag) => tag.find((point) => point.end === end)));
    const best = rows.reduce<Point | null>((a, b) => (b && (!a || b.val > a.val) ? b : a), null);
    if (!best) return null;
    const index = rows.indexOf(best);
    if (rows.some((row, i) => !row && series[i]!.length && isPart(facts, REVENUE[index]!, REVENUE[i]!))) return null;
    return { point: best, index };
  };
  const current = totalAt(newest);
  if (!current) return [];
  // Keep the same-tag comparison window, but never use a superseded amount for that period.
  const prior = series[current.index]!.find((point) => days(point.end, newest) >= 330 && days(point.end, newest) <= 430);
  const before = prior && totalAt(prior.end);
  return before ? [before.point, current.point] : [current.point];
}

/** The value for the fiscal year ending `end` (a few days' slack for 52/53-week calendars), or null. */
function at(facts: CompanyFacts, concepts: string[], end: string): number | null {
  for (const concept of concepts) {
    const point = annual(facts, concept).find((entry) => Math.abs(days(entry.end, end)) <= 7);
    if (point) return point.val;
  }
  return null;
}

/** Evidence that a year's price and the business retained after a separation may cover different operations. */
export function hasAnnualDiscontinuedOperations(facts: CompanyFacts, periodEnd: string): boolean {
  return DISCONTINUED_OPERATIONS.some((concept) => annual(facts, concept).some((point) => point.end === periodEnd && point.val !== 0));
}

const share = (part: number | null, whole: number | null) => (part === null || whole === null || whole <= 0 ? null : (part / whole) * 100);

/** Both years must come from the same report: an older report counts shares from before a later split. */
function sharesGrowth(facts: CompanyFacts, end: string): number | null {
  const series = SHARES.flatMap((concept) => annual(facts, concept, 'shares'));
  const now = series.find((point) => Math.abs(days(point.end, end)) <= 7);
  const before = series.find((point) => days(point.end, end) >= 330 && days(point.end, end) <= 430);
  return now && before && before.val > 0 && now.filed === before.filed ? (now.val / before.val - 1) * 100 : null;
}

/**
 * The company cards allow nearby fiscal end dates. A claim about a particular
 * filing is stricter. Require a direct dollar figure and revenue with the same
 * start, end, form, filing day and accession. Keep older cached rows unverified.
 */
function matchedMargins(facts: CompanyFacts, anchor: Point, now: number): AnnualFigures['marginFiling'] {
  const { accn, end, filed, form, val: revenue } = anchor;
  if (!accn || !/^\d{10}-\d{2}-\d{6}$/.test(accn) || revenue <= 0) return undefined;
  const dated = (day: string) => {
    const at = Date.parse(day);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && at <= now && new Date(at).toISOString().slice(0, 10) === day;
  };
  if (!dated(end) || !dated(filed) || filed < end) return undefined;
  const rows = (concept: string) => (facts.facts?.['us-gaap']?.[concept]?.units?.USD ?? []).filter(
    (r) => r.accn === accn && r.form === form && r.filed === filed && r.end === end &&
      r.fp === 'FY' && r.start && dated(r.start) && days(r.start, end) >= 330 && days(r.start, end) <= 400,
  );
  // Several sales tags can cover different parts of the business. Avoid
  // attributing a margin to a filing when the denominator is ambiguous.
  const sales = REVENUE.flatMap(rows);
  if (!sales.length || sales.some((r) => r.val !== revenue || r.start !== sales[0]!.start)) return undefined;
  const margin = (concept: string) => {
    const values = rows(concept).filter((r) => r.start === sales[0]!.start);
    const amount = values[0]?.val;
    if (typeof amount !== 'number' || values.some((r) => r.val !== amount)) return undefined;
    const pct = (amount / revenue) * 100;
    return Number.isFinite(pct) ? pct : undefined;
  };
  const gross = margin('GrossProfit');
  const operating = margin('OperatingIncomeLoss');
  if (gross === undefined && operating === undefined) return undefined;
  return { accession: accn, periodEnd: end, filed, ...(gross !== undefined ? { gross } : {}),
    ...(operating !== undefined ? { operating } : {}) };
}

/** The newest year as it was known at `nowMs`. Null when there is no US-dollar annual figure recent enough to show. */
export function parseCompanyFacts(filed: CompanyFacts, nowMs: number): AnnualFigures | null {
  const facts = knownBy(filed, nowMs);
  const revenueSeries = totalSales(facts);
  const incomeSeries = freshest(facts, NET_INCOME);
  const anchorSeries = revenueSeries.length && !(incomeSeries.length && days(revenueSeries.at(-1)!.end, incomeSeries.at(-1)!.end) > 200) ? revenueSeries : incomeSeries;
  const anchor = anchorSeries.at(-1);
  if (!anchor || (nowMs - Date.parse(`${anchor.end}T00:00:00Z`)) / DAY_MS > MAX_AGE_DAYS) return null;

  const revenue = anchorSeries === revenueSeries ? anchor.val : null;
  const marginFiling = revenue === null ? undefined : matchedMargins(facts, anchor, nowMs);
  const prior = revenueSeries.at(-2);
  const cost = at(facts, COST, anchor.end);
  const gross = at(facts, ['GrossProfit'], anchor.end) ?? (revenue !== null && cost !== null ? revenue - cost : null);
  const operatingCash = at(facts, OPERATING_CASH, anchor.end);
  const capex = at(facts, CAPEX, anchor.end);
  const shares = sharesGrowth(facts, anchor.end);
  const deposits = at(facts, ['Deposits'], anchor.end);
  const bank = deposits !== null && at(facts, ['InterestExpenseDeposits'], anchor.end) !== null && deposits > Math.max(0, revenue ?? 0);

  return {
    periodEnd: anchor.end,
    filed: anchor.filed,
    form: anchor.form,
    revenue,
    revenueGrowth: prior && prior.val > 0 && revenue !== null ? (revenue / prior.val - 1) * 100 : null,
    grossMargin: share(gross, revenue),
    ...(marginFiling ? { marginFiling } : {}),
    operatingMargin: share(at(facts, ['OperatingIncomeLoss'], anchor.end), revenue),
    netIncome: at(facts, NET_INCOME, anchor.end),
    // Loans and deposits run through a bank's operating cash, so it is not cash to spare.
    freeCashFlow: !bank && operatingCash !== null && capex !== null ? operatingCash - capex : null,
    cash: at(facts, CASH, anchor.end),
    longTermDebt: longTermDebt((concept) => at(facts, [concept], anchor.end))?.amount ?? null,
    ...(shares === null ? {} : { sharesGrowth: shares }),
    ...(bank ? { bank } : {}),
    ...(hasAnnualDiscontinuedOperations(facts, anchor.end) ? { discontinuedOperations: true as const } : {}),
  };
}
