/** The words of the place beside the score (mockups/nine-factor-beside-score-v3.html). */
import { HORIZON, kindName } from '@/components/tickers/evidence-words';
import { ordinal } from '@/lib/goal-deposits';
import { withWeekday } from '@/lib/local-day';
import type { Factor } from '@/lib/research/factors';
import type { Horizon } from '@/lib/research/horizons';
import type { CompanyPlace, Places } from '@/lib/research/places';

export const PLACE_TITLE = 'Place on all nine';
/** The ranking's nine kinds of evidence in its own order (FACTORS), written here because its file reads the database and this one is for the browser. */
export const KINDS: readonly Factor[] = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'];
/** With this many kinds read or fewer, a place says that it can move a lot. */
export const THIN = 4;

/** "18th of 98", or null when the company has no place on that horizon. */
export function placeText(places: Places, symbol: string, view: Horizon): string | null {
  const at = places.companies[symbol]?.at[view];
  return at ? `${ordinal(at)} of ${places.of[view]}` : null;
}

/** "75 of 100 read", or what is so when there is no place. A company the ranking does not hold is not said to have nothing read. */
export function readText(company: CompanyPlace | undefined, view: Horizon): string | null {
  if (!company) return null;
  return company.missing.length === KINDS.length ? 'nothing read' : `${company.points[view]} of 100 read`;
}

/** Every kind not read, whether or not this horizon counts it: "Big funds, US contracts, news", or "Nothing". */
export function notRead(company: CompanyPlace): string {
  const names = company.missing.map(kindName).map((name, at) => (at === 0 || name.startsWith('US ') ? name : name.charAt(0).toLowerCase() + name.slice(1)));
  return names.length ? names.join(', ') : 'Nothing';
}

/** "Missing: insiders, US contracts." for a line of its own. */
export function missingText(company: CompanyPlace): string {
  const names = notRead(company);
  if (names === 'Nothing') return 'Nothing is missing.';
  return `Missing: ${names.startsWith('US ') ? names : names.charAt(0).toLowerCase() + names.slice(1)}.`;
}

/** "Places: Thu 31 Dec", the day of the scores in them. */
export const placesDay = (places: Places | null): string | null => (places?.day ? `Places: ${withWeekday(places.day)}` : null);

/** "Place, 6 months": the heading of a column or a row. */
export const placeHeading = (view: Horizon) => `Place, ${HORIZON[view].choice === 'Recovery' ? 'recovery' : HORIZON[view].choice}`;
