/** The words of "How much Lyra has read" (mockups/evidence-coverage-v3.html). */
import { ordinal } from '@/lib/goal-deposits';
import { noYear } from '@/lib/local-day';
import type { EvidencePart, HorizonEvidence } from '@/lib/research/evidence';
import type { Factor } from '@/lib/research/factors';
import type { Horizon } from '@/lib/research/horizons';

export const CARD_TITLE = 'How much Lyra has read';
export const PAGE_TITLE = 'What Lyra has read';
export const TOO_EARLY = 'Too early to say it works';
export const NOTHING_READ = 'Nothing read for this company yet';

export const evidenceHref = (symbol: string) => `/tickers/${encodeURIComponent(symbol)}/evidence`;

export const HORIZON: Record<Horizon, { choice: string; name: string; under: string }> = {
  recovery: { choice: 'Recovery', name: 'Recovery', under: 'for recovery' },
  'six-month': { choice: '6 months', name: 'Six months', under: 'for six months' },
  'three-year': { choice: '3 years', name: 'Three years', under: 'for three years' },
};

// News with none says no number of days: one read covers 7, and some names have never been read. Lyra can be sent
// stories for a company and not be sure they are about it, so "no headlines" would not be true either.
const KIND: Record<Factor, { name: string; source: string; none: string; unfit: string }> = {
  technical: { name: 'Price setup', source: "Lyra's recovery score", none: 'Lyra has no score for it', unfit: 'Does not fit this company' },
  financial: { name: 'Company figures', source: 'Finnhub', none: 'Sales growth or margin not held', unfit: 'Does not fit this company' },
  funds: { name: 'Big funds', source: 'SEC 13F filings', none: 'No checked change from a fund', unfit: 'No fund Lyra follows names it' },
  insiders: { name: 'Insiders', source: 'SEC Form 4 filings', none: 'Not read yet', unfit: 'Its insiders file nothing with SEC' },
  awards: { name: 'US contracts', source: 'USAspending.gov', none: 'No match in US contract records', unfit: 'Does not fit this company' },
  chain: { name: 'Supply chain', source: 'Closes of linked companies', none: 'Not read yet', unfit: 'Does not fit this company' },
  theme: { name: 'Theme', source: 'Closes of its theme or industry', none: 'Too few companies in its industry to compare', unfit: 'Does not fit this company' },
  news: { name: 'News', source: 'Headlines, 10 days', none: 'No story Lyra is sure is about it', unfit: 'Does not fit this company' },
  downside: { name: 'Biggest fall', source: 'Closing prices, 180 days', none: 'No closing prices held', unfit: 'Less than 180 days of prices' },
};
export const kindName = (factor: Factor) => KIND[factor].name;

/** Where a kind that was read came from, with the day the figure was true. */
export const readWords = (part: EvidencePart) => [KIND[part.factor].source, part.asOf ? noYear(part.asOf) : null].filter(Boolean).join(' · ');

/** Why a kind was not read. */
export function missingWords(part: EvidencePart): string {
  const kind = KIND[part.factor];
  if (part.missing === 'not-read') return 'Did not load';
  if (part.missing === 'not-applicable') return kind.unfit;
  if (part.missing === 'too-old') {
    // The limit on insiders counts from the day they were read; every other limit counts from the figure's own day.
    const read = part.factor === 'insiders' ? part.readAt : null;
    const day = read ? `read ${noYear(read.slice(0, 10))}` : part.asOf ? `from ${noYear(part.asOf)}` : null;
    return `Too old${day ? `: ${day}` : ''}${part.limitDays ? `, limit ${part.limitDays} days` : ''}`;
  }
  if (part.factor === 'awards' && part.figures.awardsUsd !== undefined && part.figures.shareOfValuePct === undefined) {
    return 'Contract total known, market value unavailable';
  }
  if (part.factor === 'awards' && !part.asOf) return 'Not read yet';
  // A figure with no value: it is held, and fewer than five others have one to set it beside.
  return Object.keys(part.figures).length ? 'Too few other companies have one to compare' : kind.none;
}

const lower = (name: string) => (name.startsWith('US ') ? name : name.charAt(0).toLowerCase() + name.slice(1));
/** "Missing: big funds, insiders, US contracts, news." Only the kinds that count here. */
export function missingLine({ points, parts }: HorizonEvidence): string {
  if (points === 0 && parts.every((part) => part.missing !== 'not-read')) return NOTHING_READ;
  const gone = parts.filter((part) => part.missing && part.points > 0).map((part) => lower(kindName(part.factor)));
  return gone.length ? `Missing: ${gone.join(', ')}.` : 'Nothing is missing.';
}

/** The line under a place. One worked out while a kind did not load can change when it does. */
export function placeNote({ place, parts }: HorizonEvidence): string {
  if (parts.some((part) => part.missing === 'not-read' && part.points > 0)) return 'This can change once everything loads';
  return place ? 'Every company with evidence is ranked' : 'Nothing it counts was read';
}

export const placeWords = (at: number, of: number, horizon: Horizon) => `${ordinal(at)} of ${of} ${HORIZON[horizon].under}`;

/**
 * How long after the first saved day each horizon can first be checked: six periods that do not overlap, in trading days, at 252 a year
 * (the forward test's own rule). No date, because no day has been saved yet.
 */
export const FIRST_CHECK: Record<Horizon, { days: number; words: string }> = {
  recovery: { days: 127, words: 'about 6 months' },
  'six-month': { days: 763, words: 'about 3 years' },
  'three-year': { days: 4_543, words: 'about 18 years' },
};
