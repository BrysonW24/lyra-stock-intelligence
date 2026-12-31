/**
 * Plain words for the Emerging Winner model's output, as explore-emerging-winners.html writes a name
 * opened: its areas in everyday words ("Cash to last", not "Capital / survivability") and each area's
 * strength as Strong, Medium or Weak. Words only: every number is the engine's.
 */

import { directionsKnown } from '@/lib/emerging-winner/explanation';
import { runDay } from '@/lib/emerging-winner/run-time';
import type { EmergingWinnerResult, EWDomain } from '@/lib/emerging-winner/types';

/** Each area the model scores, in everyday words. An area not named here keeps the model's own label. */
const AREA_WORDS: Record<string, string> = {
  accumulation: 'Buying volume',
  adoption: 'Customers taking it up',
  business_quality: 'Business quality',
  capital: 'Cash to last',
  dilution: 'Risk of new shares',
  downside: 'Risk of failure',
  government: 'Government support',
  liquidity: 'Easy to trade',
  manipulation: 'Risk of hype',
  narrative: 'Attention on the story',
  sponsorship: 'Big backers',
  survivability: 'Staying power',
  technical: 'Price trend',
  theme: 'Theme strength',
};

/** An area of the model in everyday words, or its own label when there are none. */
export function areaWords(key: string, label?: string): string {
  return AREA_WORDS[key] ?? label ?? key.replace(/_/g, ' ');
}

/** A count may cover only the visible page. Signed obligations can include reversals, and cover the two years before the reading. */
export function subsignalWords(name: string): string {
  if (name === 'award_count') return 'Awards observed';
  if (name === 'contract_value_usd') return 'Net obligations over 2 years (USD)';
  return name.replace(/_/g, ' ');
}

/** An area the engine wrote by its label ("Capital / survivability"), in everyday words. */
export function labelWords(label: string, domains: ReadonlyArray<{ key: string; label: string }>): string {
  const domain = domains.find((d) => d.label === label);
  return domain ? areaWords(domain.key, domain.label) : label;
}

/**
 * The areas the model could not score, in everyday words. The engine writes each as "label - reason",
 * and the reason names its data pipelines, so only the area is kept.
 */
export function missingAreas(missing: readonly string[], domains: ReadonlyArray<{ key: string; label: string }>): string[] {
  return missing.map((entry) => labelWords(entry.split(' - ')[0]!, domains));
}

/** Which way an area moved the likeness, and by how many points. Strength alone cannot say: a weak area can add. */
export function effectWords(contribution: number): string {
  const points = Math.round(Math.abs(contribution));
  if (points === 0) return 'Barely moves the likeness';
  return contribution > 0 ? `Adds ${points} to the likeness` : `Takes ${points} off the likeness`;
}

/** Where the nightly job reads each area's figures (workers/emerging_winner/feature_source.py and main.py). */
const AREA_SOURCE: Record<string, string> = {
  accumulation: 'Daily volume: Yahoo Finance',
  business_quality: 'Company accounts: SEC and Yahoo Finance',
  capital: 'Company accounts: SEC and Yahoo Finance',
  government: 'US federal contracts: USAspending',
  liquidity: 'Volume and company size: Yahoo Finance',
  narrative: "The whole market's mood, from daily closes: Yahoo Finance",
  sponsorship: 'Insider and large fund filings: SEC',
  technical: 'Daily closes: Yahoo Finance',
  theme: "Industry: SEC, Yahoo Finance and Lyra's own list",
};

/** A ticker with an ending ("XRO.AX") is of a name listed outside the US. */
export const listedOutsideUs = (symbol: string): boolean => /\.[A-Z]+$/.test(symbol);

/** The same for a name listed outside the US, where it differs: it files nothing with the SEC, so the job asks the SEC nothing for it. */
const AREA_SOURCE_OUTSIDE_US: Record<string, string> = {
  business_quality: 'Company accounts: Yahoo Finance',
  capital: 'Company accounts: Yahoo Finance',
  theme: "Industry: Yahoo Finance and Lyra's own list",
};

/**
 * Where an area's figures are from and the day they were read, for the line under its bar. The day is the run's: the job
 * reads them all as it scores the name, and stores no other. An area with no figures says so and names no source for them.
 */
export function areaSourceWords({ key, score }: Pick<EWDomain, 'key' | 'score'>, runAt: string, symbol: string): string | undefined {
  const source = (listedOutsideUs(symbol) ? AREA_SOURCE_OUTSIDE_US[key] : undefined) ?? AREA_SOURCE[key];
  if (score === null) return source ? 'No figures read for this name' : 'Lyra has no source for this yet';
  return source ? `${source}, read ${runDay(runAt)}` : undefined;
}

const MEDIUM = 40;

/** How strong an area scored, as the render words its factors: Strong from 70, Medium from 40, Weak below. */
export function strengthWord(score: number | null | undefined): string {
  if (score == null || !Number.isFinite(score)) return 'Not assessed';
  if (score >= 70) return 'Strong';
  if (score >= MEDIUM) return 'Medium';
  return 'Weak';
}

/**
 * What did most for a name, as the drawing puts one tag under its row: the area and how strong it scored ("Price
 * trend: strong"). From a run that can say which way each area moved the likeness, the one that added most; from an
 * older run, the area the model scored strongest. None when that area is weak or was not scored.
 */
export function topDriver(result: Pick<EmergingWinnerResult, 'contributions' | 'domains' | 'strongest_domains' | 'explanation_version'>): string | null {
  const scored = (domain: EWDomain | undefined) => (domain && domain.score !== null && domain.score >= MEDIUM ? domain : undefined);
  const added = directionsKnown(result)
    ? result.contributions
        .filter(({ contribution }) => contribution > 0)
        .sort((a, b) => b.contribution - a.contribution)
        .map(({ domain }) => result.domains.find(({ key }) => key === domain))
        .find((domain) => domain !== undefined)
    : result.domains.find(({ label }) => label === result.strongest_domains[0]);
  const top = scored(added);
  return top ? `${areaWords(top.key, top.label)}: ${strengthWord(top.score).toLowerCase()}` : null;
}

/** The model's own words for a name it has not typed yet; shown once for the list, never on each row. */
export function isUnclassified(archetype: string): boolean {
  return archetype.startsWith('Unclassified');
}

/** The line under a name: "Company · group" when the scan list knows it, otherwise the model's type, when it has one. */
export function nameLine(archetype: string, name?: string): string | undefined {
  return name ?? (isUnclassified(archetype) ? undefined : archetype);
}
