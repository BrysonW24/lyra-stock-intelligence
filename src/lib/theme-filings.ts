/**
 * A new SEC filing that puts a company's place in its theme in question, by the kind of filing alone. SEC's list names
 * the items an 8-K covers, so nothing reads the text and no model is asked. It asks, it never answers: the place stays
 * as it is until someone reads the filing. Pure.
 *
 * Only an 8-K has items. A company outside the US files a 6-K, which has none, so it can never raise a question here.
 */
import { noYear, writtenDay } from '@/lib/local-day';
import type { LiveFiling } from '@/lib/sec/filings-live';
import type { ThemeCompany } from '@/lib/world-radar';

export interface FilingQuestion {
  question: string;
  /** The day SEC lists it under, as YYYY-MM-DD. */
  filed: string;
  url: string;
}

/** The questions by ticker, how many companies' lists were read, and the day the oldest of those was read. */
export interface FilingQuestions {
  bySymbol: Record<string, FilingQuestion>;
  read: number;
  readOn: string;
}

/** The items that can change what a company does or owns, the most serious first, in the words filingCovers gives them. */
const RAISES: readonly (readonly [item: string, said: string])[] = [
  ['bankruptcy or receivership', 'about bankruptcy or receivership'],
  ['item 5.01', 'that control of the company changed'],
  ['acquisition or sale completed', 'that it finished buying or selling a business or assets'],
  ['agreement ended', 'that a major agreement ended'],
  ['impairment', 'that something it owns lost value'],
  ['restructuring costs', 'about the cost of closing or cutting part of its business'],
];

function rank({ form, covers }: Pick<LiveFiling, 'form' | 'covers'>): number {
  if (form !== '8-K') return -1;
  const items = new Set((covers.split(': ')[1] ?? '').split(', '));
  return RAISES.findIndex(([item]) => items.has(item));
}

function onSecSite(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && hostname === 'www.sec.gov';
  } catch {
    return false;
  }
}

/**
 * Not seen when Lyra last looked at the role. A release and its own filing share a day, so the filing must be later than
 * the source. A check counts by its Sydney day, which starts before the same day in the US, so a filing of that day came after it.
 */
const unseen = (filed: string, { sourceDate, roleChecked }: Pick<ThemeCompany, 'sourceDate' | 'roleChecked'>) =>
  (!sourceDate || filed > sourceDate) && (!roleChecked || filed >= roleChecked);

/** The most serious filing Lyra has not looked at, the newest of its kind, or null. */
export function filingQuestion(
  company: Pick<ThemeCompany, 'symbol' | 'sourceDate' | 'roleChecked'>,
  filings: readonly Pick<LiveFiling, 'symbol' | 'form' | 'filed' | 'covers' | 'url'>[],
  today: string,
): FilingQuestion | null {
  const [found] = filings
    .filter((filing) => filing.symbol === company.symbol && filing.filed <= today && rank(filing) >= 0 && unseen(filing.filed, company) && onSecSite(filing.url))
    .sort((a, b) => rank(a) - rank(b) || b.filed.localeCompare(a.filed));
  if (!found) return null;
  return {
    question: `Does its place here still hold, after it told the SEC on ${writtenDay(found.filed)} ${RAISES[rank(found)]![1]}?`,
    filed: found.filed,
    url: found.url,
  };
}

/** The company with its filing's question. One Lyra's own check asked stands: it was asked with the source read. */
export function withFilingQuestion<T extends Pick<ThemeCompany, 'openQuestion'>>(company: T, asked: FilingQuestion | undefined): T {
  return company.openQuestion || !asked ? company : { ...company, openQuestion: asked.question };
}

/** How much was watched, for a page's last line: "New SEC filings: 28 of 121, read 30 Dec". */
export const filingsWatched = (filings: FilingQuestions | null, of: number): string =>
  `New SEC filings: ${filings ? `${filings.read} of ${of}, read ${noYear(filings.readOn)}` : 'not read'}`;

export function filingQuestions(
  companies: readonly ThemeCompany[],
  kept: { read: number; filings: readonly Pick<LiveFiling, 'symbol' | 'form' | 'filed' | 'covers' | 'url'>[] },
  readOn: string,
  today: string,
): FilingQuestions {
  return {
    bySymbol: Object.fromEntries(companies.flatMap((company) => {
      const asked = filingQuestion(company, kept.filings, today);
      return asked ? [[company.symbol, asked] as const] : [];
    })),
    read: kept.read,
    readOn,
  };
}
