/**
 * Each of a company's last quarters as first reported, beside the newest figure for it - pure. A later report can give a
 * quarter again as another amount. Pages use the newest; a view of an earlier day uses what had been filed by then.
 *
 * Either side can be not known, and then says so: the first when the quarter was only ever seen in a later report, the
 * newest when a report changed the year and not the quarter. Neither is ever put in the other's place.
 */
import type { CompanyFacts } from './parse';
import type { Filing } from './money';
import { MAX_QUARTERS, newestQuarters, quarterlyFigures, REPORTED_TAGS, rowsOf, type Changed, type QuarterFigure } from './quarters';

export const PAIRED = ['sales', 'grossProfit', 'netIncome'] as const;
export type Paired = (typeof PAIRED)[number];

export interface Side {
  value: number;
  filing: Filing;
  /** A last quarter is the year less nine months: the report the nine months came from. `filing` is the year's. */
  nineMonths?: Filing;
}

export interface FirstNewest {
  /** From the quarter's own report. Null when that is not known. */
  first: Side | null;
  /** Null when a later report changed it to an amount that is not known. */
  newest: Side | null;
  /** The amounts given in between, oldest first, when it changed more than once. */
  between?: Side[];
  /** With `newest` null: the report that changed it. */
  changedBy?: Filing;
}

export interface QuarterPair extends Record<Paired, FirstNewest | null> {
  periodStart: string;
  periodEnd: string;
}

const filingOf = ({ form, filed, accession }: Filing): Filing => ({ form, filed, accession });

/** The largest round unit a figure is a whole number of, up to a million: what it looks to be rounded to. */
const grain = (value: number): number => [1e6, 1e5, 1e4, 1e3, 1e2, 10].find((unit) => value % unit === 0) ?? 1;

/** A company that moves from tenths of a million to whole millions gives last year's 2,257.4 as 2,257. That is the same figure. */
export const restated: Changed = (before, after) => {
  const [a, b] = [grain(before), grain(after)];
  return a === b ? before !== after : Math.abs(before - after) > Math.max(a, b) / 2;
};

/** The day a side was first known: a last quarter needs both its reports. */
export const knownFrom = (side: Side): string => (side.nineMonths && side.nineMonths.filed > side.filing.filed ? side.nineMonths.filed : side.filing.filed);

/** Every report by accession, with the last day of the newest period it gives: the period the report is for. */
function reportsOf(facts: CompanyFacts): Map<string, Filing & { ownEnd: string }> {
  const reports = new Map<string, Filing & { ownEnd: string }>();
  for (const tag of REPORTED_TAGS) {
    for (const { accession, end, form, filed } of rowsOf(facts, tag)) if (end > (reports.get(accession)?.ownEnd ?? '')) reports.set(accession, { form, filed, accession, ownEnd: end });
  }
  return reports;
}

/** `none`: neither side is known. `changed` includes a figure that was changed and later changed back. */
export type Standing = 'same' | 'changed' | 'no first' | 'no newest' | 'none';

export function standingOf(pair: FirstNewest | null): Standing {
  if (!pair?.first) return pair?.newest ? 'no first' : 'none';
  if (!pair.newest) return 'no newest';
  return pair.between || pair.first.value !== pair.newest.value ? 'changed' : 'same';
}

/** The measures the company gives for at least one of these quarters. */
export const givenIn = (quarters: QuarterPair[]): Paired[] => PAIRED.filter((measure) => quarters.some((quarter) => standingOf(quarter[measure]) !== 'none'));

/**
 * How many quarters have a figure that differs or is not known, among the measures the company gives. Nought when no
 * figure was changed and none is known on one side only: a quarter with neither side is no news on its own.
 */
export function quartersToSee(quarters: QuarterPair[]): number {
  const given = givenIn(quarters);
  const standings = quarters.map((quarter) => given.map((measure) => standingOf(quarter[measure])));
  const news = standings.some((of) => of.some((standing) => standing !== 'same' && standing !== 'none'));
  return news ? standings.filter((of) => of.some((standing) => standing !== 'same')).length : 0;
}

/** The last quarters, oldest first. `accepted` is as in `quarterlyFigures`. */
export function firstAndNewest(facts: CompanyFacts, accepted: Record<string, string> = {}): QuarterPair[] {
  const reports = reportsOf(facts);
  const sideOf = (from: Pick<QuarterFigure, 'value' | 'accession' | 'filed' | 'form' | 'derivedFrom'>): Side => {
    const months = from.derivedFrom && reports.get(from.derivedFrom.nineMonthsAccession);
    return { value: from.value, filing: filingOf(from), ...(months ? { nineMonths: filingOf(months) } : {}) };
  };
  const firsts = new Map(quarterlyFigures(facts, accepted, restated).map((quarter) => [quarter.periodEnd, quarter]));
  const newests = new Map(newestQuarters(facts, restated).map((quarter) => [quarter.periodEnd, quarter]));
  return [...new Set([...firsts.keys(), ...newests.keys()])].sort().slice(-MAX_QUARTERS).map((end): QuarterPair => {
    const { periodStart } = (firsts.get(end) ?? newests.get(end))!;
    const before = new Date(Date.parse(periodStart) - 86_400_000).toISOString().slice(0, 10);
    const pair = (measure: Paired): FirstNewest | null => {
      const figure = firsts.get(end)?.[measure] ?? null;
      const later = newests.get(end)?.periodStart === periodStart ? (newests.get(end)![measure] ?? null) : null;
      if (!figure) return later && { first: null, newest: sideOf(later) };
      // Seen first beside a later quarter, in that one's report: what its own report said is not known.
      const isOwn = reports.get(figure.accession)?.ownEnd === end && (!figure.derivedFrom || reports.get(figure.derivedFrom.nineMonthsAccession)?.ownEnd === before);
      const first = isOwn ? sideOf(figure) : null;
      const revisions = figure.revisions ?? [];
      const last = revisions.at(-1);
      if (last && last.value === null) return { first, newest: null, changedBy: filingOf(last) };
      const known = revisions.flatMap((revision) => (revision.value === null ? [] : [sideOf({ ...revision, value: revision.value })]));
      const between = known.slice(0, -1);
      return { first, newest: known.at(-1) ?? sideOf(figure), ...(first && between.length ? { between } : {}) };
    };
    return { periodStart, periodEnd: end, sales: pair('sales'), grossProfit: pair('grossProfit'), netIncome: pair('netIncome') };
  });
}
