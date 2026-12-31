/**
 * A company's last quarters out of SEC EDGAR "company facts" - pure.
 *
 * Each figure is the one the company first reported for that quarter, tied to the filing it first
 * appeared in. When a later filing gives the same quarter a different figure (a restated comparative),
 * the first one stays the figure and the later one is listed beside it as a revision: it is never
 * swapped in. A fourth quarter is not filed on its own, so it is the year less the first nine months,
 * both under the same tag and from the same fiscal start. When a later filing restates either part, the
 * fourth quarter is listed as restated too, with its new figure once both parts are on the new footing.
 * Sales are the largest figure filed for the quarter: a company can file a part of them under another tag.
 * When the tag that holds the total gives no figure for a quarter, its sales are not known: the part is
 * never shown in its place. Only US-dollar facts under US accounting rules are read. No share price, no
 * calendar-quarter guessing, no currency conversion.
 */
import type { CompanyFacts, FactRow } from './parse';

type Row = FactRow & { fy?: number };

export interface Revision {
  /** Null on a worked-out fourth quarter when only one of its parts has been given again: it was restated, and to what is not known. */
  value: number | null;
  accession: string;
  filed: string;
  form: string;
  /** A fourth quarter: the later filings its restated figure is worked out from. */
  derivedFrom?: { yearAccession: string; nineMonthsAccession: string };
}

export interface QuarterFigure {
  /** As first reported. */
  value: number;
  /** The filing it first appeared in. */
  accession: string;
  filed: string;
  form: string;
  /** A fourth quarter: the year less the first nine months, both from filings named here. */
  derivedFrom?: { yearAccession: string; nineMonthsAccession: string };
  /** Later filings that gave this quarter another figure, oldest first. The first figure is still `value`. */
  revisions?: Revision[];
}

export const QUARTER_MEASURES = ['sales', 'grossProfit', 'operatingProfit', 'netIncome'] as const;
export type QuarterMeasure = (typeof QUARTER_MEASURES)[number];

/** How each measure is worked out, for printing beside it. */
export const MEASURE_WORDS: Record<QuarterMeasure, string> = {
  sales: 'Sales, as filed',
  grossProfit: 'Gross profit, as filed',
  operatingProfit: 'Operating profit, as filed',
  netIncome: 'Net income, as filed',
};

export interface Quarter extends Record<QuarterMeasure, QuarterFigure | null> {
  periodStart: string;
  periodEnd: string;
  /** The company's own fiscal year and quarter, from the report for this quarter. Null when the quarter was first seen as a comparative in a later report. */
  fiscalYear: number | null;
  fiscalQuarter: 1 | 2 | 3 | 4 | null;
}

const TAGS: Record<QuarterMeasure, string[]> = {
  sales: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet'],
  grossProfit: ['GrossProfit'],
  operatingProfit: ['OperatingIncomeLoss'],
  netIncome: ['NetIncomeLoss', 'ProfitLoss'],
};

/** Every tag a quarter's figures are read from, and those for sales alone. */
export const REPORTED_TAGS = Object.values(TAGS).flat();
export const SALES_TAGS = TAGS.sales;

export const MAX_QUARTERS = 8;
const DAY_MS = 86_400_000;
export const QUARTER_DAYS = [80, 100] as const;
export const NINE_MONTH_DAYS = [260, 285] as const;
export const YEAR_DAYS = [350, 380] as const;
/** A report for a quarter is filed within this of its end; a figure first seen later than that came as a comparative. */
const TIMELY_DAYS = 100;

const ORIGINAL_FORMS = new Set(['10-Q', '10-K']);
const READ_FORMS = new Set(['10-Q', '10-K', '10-Q/A', '10-K/A']);
const isDay = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day));
export const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
export const within = (n: number, [low, high]: readonly [number, number]) => n >= low && n <= high;

export interface Seen {
  start: string;
  end: string;
  val: number;
  filed: string;
  form: string;
  accession: string;
  fy: number | null;
  fp: string;
}

/** One tag's rows, in US dollars unless `unit` says otherwise, that carry a period, a figure and the filing they came from. */
export function rowsOf(facts: CompanyFacts, tag: string, unit = 'USD'): Seen[] {
  const out: Seen[] = [];
  for (const row of (facts.facts?.['us-gaap']?.[tag]?.units?.[unit] ?? []) as Row[]) {
    const { start, end, val, filed, form = '', accn } = row;
    if (!isDay(start) || !isDay(end) || !isDay(filed) || typeof val !== 'number' || !Number.isFinite(val)) continue;
    if (!READ_FORMS.has(form) || typeof accn !== 'string' || !accn) continue;
    out.push({ start, end, val, filed, form, accession: accn, fy: Number.isInteger(row.fy) ? row.fy! : null, fp: row.fp ?? '' });
  }
  return out;
}

interface Reported {
  first: Seen;
  /** Every filing that gives this period, oldest first, whether or not it changed the figure. */
  filings: Seen[];
  revisions: Revision[];
}

/** Compare explicitly zoned SEC clocks in UTC. Parse whole seconds to preserve any finer source
 * precision separately. Date.parse alone can roll an impossible day or 24:00 into the next day. */
function acceptanceInstant(text: string | undefined): string | null {
  if (!text) return null;
  const match = /^(\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d+))?(Z|[+-]\d\d:?\d\d)$/.exec(text);
  if (!match) return null;
  const day = text.slice(0, 10);
  if (!isDay(day) || new Date(day).toISOString().slice(0, 10) !== day) return null;
  const seconds = Date.parse(match[1]! + match[3]!);
  if (!Number.isFinite(seconds)) return null;
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  return `${new Date(seconds).toISOString().slice(0, 19)}.${fraction}`;
}

/**
 * The figure first reported for one period, with what later filings said instead. Null when the first
 * figure is not known: an amendment came first, one filing gives two figures, or two filings of one
 * day disagree and SEC's acceptance times (`accepted`, by accession) do not say which came first.
 */
function firstReported(rows: Seen[], accepted: Record<string, string>, changed: Changed): Reported | null {
  const byFiling = new Map<string, Seen>();
  for (const row of rows) {
    const seen = byFiling.get(row.accession);
    if (seen && seen.val !== row.val) return null;
    byFiling.set(row.accession, row);
  }
  // The accession selects a stable citation for matching amounts. It never establishes chronology.
  const timed = [...byFiling.values()].map((row) => ({ row, at: acceptanceInstant(accepted[row.accession]) }));
  // One missing time makes that day's order unknown. In particular an amendment without a time
  // must not sort before a matching original merely because the missing time sorts first.
  const incomplete = new Set(timed.filter(({ at }) => at === null).map(({ row }) => row.filed));
  timed.sort((a, b) => a.row.filed.localeCompare(b.row.filed)
    || (incomplete.has(a.row.filed) ? 0 : a.at!.localeCompare(b.at!))
    || Number(ORIGINAL_FORMS.has(b.row.form)) - Number(ORIGINAL_FORMS.has(a.row.form))
    || a.row.accession.localeCompare(b.row.accession));
  const first = timed[0]?.row;
  if (!first || !ORIGINAL_FORMS.has(first.form)) return null;
  const sameDay = timed.filter(({ row }) => row.filed === first.filed);
  if (sameDay.some(({ row }) => row.val !== first.val)) {
    // Every change on the first day needs a known instant and one amount at that instant.
    const amounts = new Map<string, number>();
    for (const { row, at } of sameDay) {
      if (at === null || (amounts.has(at) && amounts.get(at) !== row.val)) return null;
      amounts.set(at, row.val);
    }
  }
  const ordered = timed.map(({ row }) => row);
  return { first, filings: ordered, revisions: revisionsOf(ordered, changed) };
}

/** Whether a later filing's figure for a period counts as another figure. */
export type Changed = (before: number, after: number) => boolean;
const differs: Changed = (before, after) => before !== after;

/** Each filing that gave another figure than the one standing before it, from filings in order. */
function revisionsOf(ordered: Seen[], changed: Changed): Revision[] {
  const revisions: Revision[] = [];
  let last = ordered[0]!.val;
  for (const row of ordered.slice(1)) {
    if (!changed(last, row.val)) continue;
    revisions.push({ value: row.val, accession: row.accession, filed: row.filed, form: row.form });
    last = row.val;
  }
  return revisions;
}

/**
 * The filings that give one period, for its newest figure alone: which came first need not be known. Null when the newest
 * day's filings disagree, unless a corrected report among them settles it. An older filing that gives two figures is left out.
 */
function lastReported(rows: Seen[], changed: Changed): Reported | null {
  const twice = new Set(rows.filter((row) => rows.some((other) => other.accession === row.accession && other.val !== row.val)).map((row) => row.accession));
  const newest = rows.reduce((day, row) => (row.filed > day ? row.filed : day), '');
  const onDay = rows.filter((row) => row.filed === newest);
  const amended = onDay.filter((row) => !ORIGINAL_FORMS.has(row.form));
  const settled = amended.length ? amended : onDay;
  if (new Set(settled.map((row) => row.val)).size !== 1) return null;
  const older = rows.filter((row) => row.filed < newest && !twice.has(row.accession)).sort((a, b) => a.filed.localeCompare(b.filed) || a.accession.localeCompare(b.accession));
  const filings = [...older, settled[0]!];
  return { first: filings[0]!, filings, revisions: revisionsOf(filings, changed) };
}

interface Found {
  start: string;
  end: string;
  figure: QuarterFigure;
  fy: number | null;
  fp: string;
}

const figureOf = ({ first, revisions }: Reported): QuarterFigure => ({
  value: first.val, accession: first.accession, filed: first.filed, form: first.form, ...(revisions.length ? { revisions } : {}),
});

/**
 * What later filings did to a worked-out fourth quarter. Its new figure is known only when the year was given
 * again at or after the nine months' own restatement; a year on one footing less nine months on another is no quarter.
 * So when the year is restated once more after that, the quarter is not known until the nine months are given again too.
 */
function fourthQuarterRevisions(year: Reported, months: Reported, changed: Changed): Revision[] {
  const newest = [...year.revisions, ...months.revisions].sort((a, b) => a.filed.localeCompare(b.filed)).at(-1);
  if (!newest) return [];
  const monthsChanged = months.revisions.at(-1);
  const joined = monthsChanged ? year.filings.findIndex((filing) => filing.filed >= monthsChanged.filed) : -1;
  if (joined < 0) return [{ ...newest, value: null }];
  const lastYear = year.filings.at(-1)!;
  const lastMonths = months.filings.at(-1)!;
  const restatedAgain = year.filings.slice(joined + 1).filter((filing, i) => changed(year.filings[joined + i]!.val, filing.val)).at(-1);
  if (restatedAgain && lastMonths.filed < restatedAgain.filed) return [{ ...newest, value: null }];
  const value = lastYear.val - lastMonths.val;
  if (!changed(year.first.val - months.first.val, value)) return [];
  return [{
    value, accession: lastYear.accession, filed: lastYear.filed, form: lastYear.form,
    derivedFrom: { yearAccession: lastYear.accession, nineMonthsAccession: lastMonths.accession },
  }];
}

/** The newest figure of a worked-out fourth quarter, or null when its year and its nine months are not on one footing. */
function newestFourth(year: Reported, months: Reported, changed: Changed): QuarterFigure | null {
  if (fourthQuarterRevisions(year, months, changed).at(-1)?.value === null) return null;
  const [lastYear, lastMonths] = [year.filings.at(-1)!, months.filings.at(-1)!];
  return {
    value: lastYear.val - lastMonths.val, accession: lastYear.accession, filed: lastYear.filed, form: lastYear.form,
    derivedFrom: { yearAccession: lastYear.accession, nineMonthsAccession: lastMonths.accession },
  };
}

/**
 * `first`: each figure as first reported, with what later filings said. `newest`: as the newest filing that gives it has it.
 * A company can move its sales to another tag. `first` then takes the larger of the two; `own` the one that was filed first.
 */
type Reading = 'first' | 'own' | 'newest';

/** Every quarter one tag gives, by period end: filed quarters, and fourth quarters worked out from the year. */
function quartersOf(facts: CompanyFacts, tag: string, accepted: Record<string, string>, reading: Reading, changed: Changed): Map<string, Found> {
  const periods = new Map<string, Seen[]>();
  for (const row of rowsOf(facts, tag)) {
    const id = `${row.start}|${row.end}`;
    periods.set(id, [...(periods.get(id) ?? []), row]);
  }
  const reported = [...periods.values()].flatMap((rows) => {
    const found = reading === 'newest' ? lastReported(rows, changed) : firstReported(rows, accepted, changed);
    return found ? [{ ...found, start: rows[0]!.start, end: rows[0]!.end, length: days(rows[0]!.start, rows[0]!.end) }] : [];
  });

  const byEnd = new Map<string, Found | null>();
  // Two periods of quarter length ending on one day: which is the quarter is not known.
  const put = (found: Found) => void byEnd.set(found.end, byEnd.has(found.end) ? null : found);
  for (const period of reported.filter((entry) => within(entry.length, QUARTER_DAYS))) {
    const { val, accession, filed, form } = period.filings.at(-1)!;
    put({ start: period.start, end: period.end, figure: reading === 'newest' ? { value: val, accession, filed, form } : figureOf(period), fy: period.first.fy, fp: period.first.fp });
  }
  for (const year of reported.filter((entry) => within(entry.length, YEAR_DAYS))) {
    if (byEnd.has(year.end)) continue;
    // Same tag, same fiscal start: the only subtraction made.
    const nine = reported.filter((entry) => entry.start === year.start && within(entry.length, NINE_MONTH_DAYS) && within(days(entry.end, year.end), QUARTER_DAYS));
    if (nine.length !== 1) continue;
    const [months] = nine;
    const start = new Date(Date.parse(months!.end) + DAY_MS).toISOString().slice(0, 10);
    if (reading === 'newest') {
      const figure = newestFourth(year, months!, changed);
      if (figure) put({ start, end: year.end, fy: year.first.fy, fp: '', figure });
      continue;
    }
    // Nine months restated before the year was filed: the year is on the new footing and the first figure is not.
    if (months!.revisions.some((revision) => revision.filed <= year.first.filed)) continue;
    const revisions = fourthQuarterRevisions(year, months!, changed);
    put({
      start, end: year.end, fy: year.first.fy, fp: year.first.fp === 'FY' ? 'Q4' : '',
      figure: {
        value: year.first.val - months!.first.val, accession: year.first.accession, filed: year.first.filed, form: year.first.form,
        derivedFrom: { yearAccession: year.first.accession, nineMonthsAccession: months!.first.accession },
        ...(revisions.length ? { revisions } : {}),
      },
    });
  }
  return new Map([...byEnd].filter((entry): entry is [string, Found] => entry[1] !== null));
}

/**
 * True when `hit`, from one sales tag, may be only a part of the quarter's sales, because another tag that gives no
 * figure for the quarter is larger. Either that tag has a larger figure filed for this quarter, or for the year it
 * closes, that could not be used; or one filing gives it the larger of the two for the same period. Within a year of this
 * quarter one such period is enough. Further back it takes two, as Zscaler once filed a single wrong figure as Revenues, in
 * 2018; and only since the two tags last gave the same figure, as from then on both are the total.
 * `beside` is which filings' larger figures count against it: another day's may be an older or a newer total.
 */
function mayBePart(hit: Found, own: Seen[], other: Seen[], beside: (filed: string) => boolean): boolean {
  const largest = (rows: Seen[], span: readonly [number, number]) => Math.max(...rows.filter((row) => row.end === hit.end && beside(row.filed) && within(days(row.start, row.end), span)).map((row) => row.val));
  if (largest(other, QUARTER_DAYS) > hit.figure.value) return true;
  const ownYear = largest(own, YEAR_DAYS);
  if (Number.isFinite(ownYear) && largest(other, YEAR_DAYS) > ownYear) return true;
  const id = (row: Seen) => `${row.accession}|${row.start}|${row.end}`;
  const same = new Map(own.map((row) => [id(row), row.val]));
  const both = other.filter((row) => same.has(id(row))).sort((a, b) => `${a.filed}|${a.end}`.localeCompare(`${b.filed}|${b.end}`));
  const isLarger = (row: Seen) => row.val > same.get(id(row))!;
  if (both.some((row) => isLarger(row) && Math.abs(days(row.end, hit.end)) <= YEAR_DAYS[1])) return true;
  const sinceEqual = both.slice(both.map(isLarger).lastIndexOf(false) + 1);
  return new Set(sinceEqual.map((row) => row.end)).size > 1;
}

/**
 * The company's last quarters, oldest first, at most eight. `accepted` is SEC's acceptance time by
 * accession (./filing-index.ts), used only to order two filings of one day.
 */
export function quarterlyFigures(facts: CompanyFacts, accepted: Record<string, string> = {}): Quarter[] {
  return readQuarters(facts, accepted, 'first', differs);
}

/** The same quarters, with sales from the report that gave them first, whichever tag it used (./first-newest.ts). */
export function ownQuarters(facts: CompanyFacts, accepted: Record<string, string>, changed: Changed): Quarter[] {
  return readQuarters(facts, accepted, 'own', changed);
}

/** The same quarters, each figure as the newest filing that gives it has it, even where the first one is not known (./first-newest.ts). */
export function newestQuarters(facts: CompanyFacts, changed: Changed): Quarter[] {
  return readQuarters(facts, {}, 'newest', changed);
}

function readQuarters(facts: CompanyFacts, accepted: Record<string, string>, reading: Reading, changed: Changed): Quarter[] {
  const found = Object.fromEntries(QUARTER_MEASURES.map((measure) => [measure, TAGS[measure].map((tag) => quartersOf(facts, tag, accepted, reading, changed))])) as Record<QuarterMeasure, Map<string, Found>[]>;
  const salesRows = TAGS.sales.map((tag) => rowsOf(facts, tag));
  /** The tag may change between periods: of the tags that have the period, the first in the list gives it. */
  const pick = (measure: QuarterMeasure, end: string): Found | null => {
    const given = found[measure].flatMap((byEnd, tag) => (byEnd.has(end) ? [{ hit: byEnd.get(end)!, tag }] : []));
    // The newest figure is the newest report's, never a larger one it has since dropped; the first is the first report's.
    const day = given.map(({ hit }) => hit.figure.filed).sort().at(reading === 'own' ? 0 : -1)!;
    const hits = reading === 'first' || measure !== 'sales' ? given : given.filter(({ hit }) => hit.figure.filed === day);
    const beside = (filed: string) => reading === 'first' || (reading === 'own' ? filed <= day : filed >= day);
    if (measure !== 'sales' || !hits.length) return hits[0]?.hit ?? null;
    // Two tags that start the quarter on different days: which span is the quarter is not known.
    if (hits.some(({ hit }) => hit.start !== hits[0]!.hit.start)) return null;
    // Of the sales figures for one span, the largest is the total; a smaller one is a part of it.
    const best = hits.reduce((a, b) => (b.hit.figure.value > a.hit.figure.value ? b : a));
    const silent = salesRows.filter((_, tag) => !hits.some((entry) => entry.tag === tag));
    return silent.some((rows) => mayBePart(best.hit, salesRows[best.tag]!, rows, beside)) ? null : best.hit;
  };

  const ends = new Set<string>();
  for (const measure of ['sales', 'netIncome'] as const) for (const byEnd of found[measure]) for (const end of byEnd.keys()) ends.add(end);

  // A quarter with neither sales nor net income known has nothing to show, and takes no place among the eight.
  const anchored = [...ends].sort().flatMap((end) => {
    const anchor = pick('sales', end) ?? pick('netIncome', end);
    return anchor ? [{ end, anchor }] : [];
  });
  return anchored.slice(-MAX_QUARTERS).map(({ end, anchor }): Quarter => {
    const timely = days(end, anchor.figure.filed) <= TIMELY_DAYS;
    const quarter = /^Q[1-4]$/.test(anchor.fp) ? (Number(anchor.fp[1]) as 1 | 2 | 3 | 4) : null;
    const figure = (measure: QuarterMeasure) => {
      const hit = pick(measure, end);
      // A figure for another span ending the same day is not this quarter's.
      return hit && hit.start === anchor.start ? hit.figure : null;
    };
    return {
      periodStart: anchor.start, periodEnd: end,
      fiscalYear: timely && quarter !== null ? anchor.fy : null,
      fiscalQuarter: timely && anchor.fy !== null ? quarter : null,
      sales: figure('sales'), grossProfit: figure('grossProfit'), operatingProfit: figure('operatingProfit'), netIncome: figure('netIncome'),
    };
  });
}

/**
 * The last day of the newest period the company has reported sales or net income for, whether or not a quarter's
 * figure could be read from it. Kept beside the quarters, so a newest quarter that is not known can be told from none.
 */
export function newestPeriodEnd(facts: CompanyFacts): string | null {
  const ends = [...TAGS.sales, ...TAGS.netIncome].flatMap((tag) => rowsOf(facts, tag).filter((row) => days(row.start, row.end) >= QUARTER_DAYS[0]).map((row) => row.end));
  return ends.sort().at(-1) ?? null;
}

/**
 * The newest quarter beside the same quarter a year earlier, or null when either is missing. `newestEnd` is
 * `newestPeriodEnd`: when the newest quarter is not known, the one before it is never compared in its place.
 */
export function againstYearEarlier(quarters: Quarter[], newestEnd: string | null): { latest: Quarter; yearEarlier: Quarter } | null {
  const latest = quarters.at(-1);
  if (!latest || latest.periodEnd !== newestEnd) return null;
  const fits = quarters.filter((quarter) => within(days(quarter.periodEnd, latest.periodEnd), YEAR_DAYS));
  return fits.length === 1 ? { latest, yearEarlier: fits[0]! } : null;
}
