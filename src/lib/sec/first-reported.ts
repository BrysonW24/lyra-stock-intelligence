/**
 * What a company first said about a year, beside what its newest report says - pure. A later report can restate a year
 * (a division sold, a rule changed), and AMD's 2017 went from a profit to a loss that way. The newest figures are the
 * ones to compare years by; the first ones are what a reader of that day saw. Neither is ever put in the other's place.
 */
import { HISTORY_YEARS } from './history';
import { NET_INCOME, REVENUE, days, knownBy, type CompanyFacts } from './parse';
import { profitYears, type ProfitYear } from './profit-steps';

export interface ReportedYear {
  /** The fiscal year's last day, YYYY-MM-DD. */
  periodEnd: string;
  /** From the year's own report. Null when that is not known: the year was first seen beside a later one, or gives no clear total. */
  first: Omit<ProfitYear, 'periodEnd'> | null;
  /** From the newest report that gives the year. The same filing as `first` until a later one gives it again. */
  newest: Omit<ProfitYear, 'periodEnd'>;
}

const OWN_REPORT = /^(10-K|10-KT|20-F|40-F)$/;
/** A year's own report is filed well within this. One filed later is the next year's, with this year beside it. */
const OWN_REPORT_DAYS = 365;

/** The day the year's own report was filed, or null when the first filing to give the year is not it. */
function firstFiled(facts: CompanyFacts, periodEnd: string): string | null {
  const rows = [...REVENUE, ...NET_INCOME]
    .flatMap((concept) => facts.facts?.['us-gaap']?.[concept]?.units?.USD ?? [])
    .filter((row) => row.fp === 'FY' && row.start && row.end && row.filed && days(row.start, row.end) >= 330 && Math.abs(days(row.end, periodEnd)) <= 7)
    .sort((a, b) => a.filed!.localeCompare(b.filed!));
  const first = rows[0];
  return first && OWN_REPORT.test(first.form ?? '') && days(periodEnd, first.filed!) <= OWN_REPORT_DAYS ? first.filed! : null;
}

const figuresOf = ({ sales, gross, operating, profit, filing }: ProfitYear) => ({ sales, gross, operating, profit, filing });

/** The last years, newest first. Each side's figures come from one filing, which it names. */
export function reportedYears(facts: CompanyFacts, maxYears = HISTORY_YEARS): ReportedYear[] {
  return profitYears(facts, maxYears).map((year) => {
    const day = firstFiled(facts, year.periodEnd);
    const then = day === null ? undefined : profitYears(knownBy(facts, Date.parse(day)), 1)[0];
    const own = then?.filing && Math.abs(days(then.periodEnd, year.periodEnd)) <= 7 ? then : null;
    return { periodEnd: year.periodEnd, first: own && figuresOf(own), newest: figuresOf(year) };
  });
}
