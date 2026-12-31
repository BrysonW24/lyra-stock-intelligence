import { firstSentence, nameCase, sentenceCase } from '@/components/simple/award-text';
import type { GovAward } from '@/lib/gov-awards';

/** The second line under the page's name, the same while it loads and after. */
export const AWARDS_SUB = 'US contracts to companies Lyra follows';

/** The names a contract is told with. */
export interface AwardNames {
  /** Company by ticker, from the scan list. */
  companies: Record<string, string>;
  /** Industry by ticker, from the scan list. */
  industries: Record<string, string>;
  /** A theme's own name ("Defence & Drones"). */
  wholeTheme: (theme: string) => string;
  /** A theme's short name ("Defence"), for a chip and a tag. */
  themeName: (theme: string) => string;
}

/** Words from the company names Lyra knows for this award, so the agency's capitals never lower them. */
function namesFor(award: GovAward, { companies }: AwardNames): string[] {
  return [award.recipient, ...award.tickers.map((ticker) => companies[ticker]).filter((name): name is string => Boolean(name))];
}

/** The company's name as Lyra knows it, or as the record gives it. */
export function companyOf(award: GovAward, { companies }: AwardNames): string {
  return (award.tickers[0] && companies[award.tickers[0]]) || nameCase(award.recipient);
}

/** The award's own words in sentence case. Empty where the record gave none. */
export function describedAs(award: GovAward, names: AwardNames): string {
  return sentenceCase(award.summary, namesFor(award, names));
}

/** The award's own words as a title: its first sentence, or the company's name where the record gave no words. */
export function awardTitle(award: GovAward, names: AwardNames): string {
  return award.summary.trim() ? firstSentence(describedAs(award, names)) : companyOf(award, names);
}

/** Ticker, company and industry over an opened award: "AMSC · American Superconductor · Power". */
export function whoLine(award: GovAward, names: AwardNames): string {
  const symbol = award.tickers[0];
  return [symbol || award.agency, companyOf(award, names), (symbol && names.industries[symbol]) || names.wholeTheme(award.theme)].filter(Boolean).join(' · ');
}
