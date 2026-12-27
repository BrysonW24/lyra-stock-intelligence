/**
 * What the pages show from one company's SEC accounts, worked out in one place - pure.
 *
 * Two callers, so the two can never disagree: ./read.ts, when the app reads SEC itself, and the morning job, which saves
 * the answer for the pages to read (scripts/account-figures.mjs, run by workers/company_value). That script runs this
 * file with plain Node, so this file and the ones it uses import only each other, by relative path.
 */
import { salesYears, type SalesYear } from './history';
import { nineMonthReports, profitAShare, type Filing, type PerShare } from './money';
import { parseCompanyFacts, type AnnualFigures, type CompanyFacts } from './parse';
import { profitYears, type ProfitYear } from './profit-steps';
import { newestPeriodEnd, quarterlyFigures, type Quarter } from './quarters';

export interface QuarterFigures {
  /** Oldest first, at most eight. Empty when SEC holds no US-dollar quarterly figures for the company. */
  quarters: Quarter[];
  /** The end of the newest period reported, later than the last quarter's when the newest one is not known. */
  newestEnd: string | null;
  /** Sales for the last years, oldest first. */
  years: SalesYear[];
  /** Where the last years' sales went, newest first. */
  profit: ProfitYear[];
  /** Profit a share against a year earlier, or null when no one filing gives both. */
  perShare: PerShare | null;
  /** The nine-month reports the last quarters were worked out from, by accession. */
  nineMonths: Record<string, Filing>;
}

/** `accepted`: SEC's acceptance times by accession, where they are known, to order two filings of one day. */
export function quarterFigures(facts: CompanyFacts, accepted: Record<string, string> = {}): QuarterFigures {
  const quarters = quarterlyFigures(facts, accepted);
  return { quarters, newestEnd: newestPeriodEnd(facts), years: salesYears(facts), profit: profitYears(facts), perShare: profitAShare(facts), nineMonths: nineMonthReports(facts, quarters) };
}

/** Everything the morning job saves about one company. `figures` is null when SEC has no recent US-dollar yearly accounts. */
export const accountFigures = (facts: CompanyFacts, nowMs: number): QuarterFigures & { figures: AnnualFigures | null } => ({ figures: parseCompanyFacts(facts, nowMs), ...quarterFigures(facts) });
