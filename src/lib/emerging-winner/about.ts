/**
 * What an opened name's company does, from words Lyra already stores, each with its source: the sentence written from
 * its annual report where there is one, else a few words from Lyra's own theme research. With neither, a name of a run
 * has the industry it files under (filed.ts), or no line: nothing is written for the page, and nothing is worked out from
 * the company's name.
 */
import { doesSourceWords, readCompanyFacts } from '@/lib/ingestion/company-facts';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getNode, getThemeCompanies } from '@/lib/world-radar';
import type { EWAbout } from './types';
import { listedOutsideUs } from './words';

/** The list a name is on: a run of the model takes its names from the exchanges' own lists, Today's scan from Lyra's. */
export type NameList = 'run' | 'scan';
const LISTED_BY: Record<NameList, { us: string; asx: string }> = {
  run: { us: 'SEC ticker list', asx: 'FinanceDatabase' },
  scan: { us: "Lyra's scan list", asx: "Lyra's scan list" },
};

/**
 * Where a name is listed, with the list that says so. A ticker with an ending is listed outside the US; one from a
 * market this page has no words for says nothing. The SEC's list also holds names traded over the counter, so a US name
 * is "traded" there, not "listed".
 */
export function listedWords(symbol: string, list: NameList = 'run'): string | null {
  if (symbol.endsWith('.AX')) return `Listed on the ASX (source: ${LISTED_BY[list].asx})`;
  return listedOutsideUs(symbol) ? null : `Traded in the US (source: ${LISTED_BY[list].us})`;
}

/** A few words from the theme research, or the link of the supply chain it sits on, as a theme's own list has it. */
export function researchAbout(symbol: string, list: NameList = 'run'): EWAbout | null {
  const company = getThemeCompanies().find((each) => each.symbol === symbol);
  const text = company && (company.whatItDoes ?? (company.nodes[0] ? getNode(company.nodes[0])?.name : undefined));
  return text ? { text, listed: listedWords(symbol, list), source: `From Lyra's research, ${RESEARCH_AS_OF}` } : null;
}

/** 'unread' is a stored sentence that could not be read just now, with no words of Lyra's own to show for it. */
export async function readAbout(symbol: string, list: NameList = 'run'): Promise<EWAbout | 'unread' | null> {
  const research = researchAbout(symbol, list);
  const db = await createSupabaseServerClient();
  if (!db) return research;
  const { facts, unread } = await readCompanyFacts(db, symbol);
  if (facts.does) return { text: facts.does.text, listed: listedWords(symbol, list), source: doesSourceWords(facts.does), href: facts.does.sourceUrl };
  return research ?? (unread ? 'unread' : null);
}
