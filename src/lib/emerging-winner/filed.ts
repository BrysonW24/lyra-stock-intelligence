/** What the nightly job read of a company in the SEC's own file, in words, for a name opened on Rising names. */
import { exchangeWords, industryWords } from '@/components/tickers/where-it-sits';
import { SHELL_CODE } from './industries';
import { runDay } from './run-time';
import type { EWAbout, EWFiledCompany } from './types';

/** SEC's words for an industry as a line of their own: "Services-Prepackaged Software" is "Prepackaged software". */
function filedIndustry(industry: string): string {
  const words = industryWords(industry).replace(/,? nec$/, '').replace(/\s*&\s*/g, ' and ').replace(/\btv\b/g, 'TV').replace(/, \(/g, ' (').replace(/ sys$/, ' systems');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What an opened name's company does, with what the job read added: the exchange it is on, and its industry where there
 * are no other words. A run from before the job kept them changes nothing.
 */
export function withFiled(about: EWAbout | 'unread' | null, company: EWFiledCompany | null | undefined, runAt: string | null): EWAbout | 'unread' | null {
  if (!company || !runAt) return about;
  const from = `SEC, read ${runDay(runAt)}`;
  const exchange = exchangeWords(company.exchange);
  const listed = exchange && `${exchange === 'OTC' ? 'Traded over the counter' : `Listed on ${exchange}`} (source: ${from})`;
  if (about && about !== 'unread') return listed ? { ...about, listed } : about;
  if (!company.industry || company.sic === SHELL_CODE) return about;
  return { text: filedIndustry(company.industry), listed, source: `Its industry on file with the ${from}` };
}
