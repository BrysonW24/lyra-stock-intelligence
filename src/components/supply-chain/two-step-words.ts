import type { SupplyRecord, TwoSteps } from '@/lib/findings/supply-records';
import { notYetSupplied, type SupplyStage } from '@/lib/findings/supply-stage';
import { writtenDay } from '@/lib/local-day';

/** The shapes and words of two-steps.ts that a screen in the browser needs. The records themselves are read on the server. */

/** The companies a path names, in order. */
export const namesOf = ({ supplier, company, customer }: TwoSteps): string[] => [supplier, company, customer].filter((name): name is string => name !== null);

/** The records a path has, in order: one or two. */
export const recordsOf = ({ first, second }: TwoSteps): SupplyRecord[] => [first, second].filter((record): record is SupplyRecord => record !== null);

/** What Lyra's own research holds on a company a record names. Empty for one it has none on, such as a private company. */
export interface KnownCompany {
  symbol?: string;
  whatItDoes?: string;
}
export type Known = Record<string, KnownCompany>;

const SHORT_STAGE: Record<SupplyStage, string> = { planned: 'Planned', agreed: 'Agreed', delivered: 'Delivered', in_use: 'In use' };
/** How far a supply got, in a word or two. A record with no stage says so, so it is never read as a delivery. */
export const shortStage = (stage: SupplyStage | undefined): string => (stage ? SHORT_STAGE[stage] : 'Stage not stated');

/** The day a record was published, then when the supply is for. A bare year says which it is, so it never reads as a second date. */
export function datedRecord({ published, period, stage }: Pick<SupplyRecord, 'published' | 'period' | 'stage'>): string {
  if (!period) return writtenDay(published);
  const what = /^\d/.test(period) ? `${notYetSupplied(stage) ? 'due' : 'period'} ` : '';
  return `${writtenDay(published)}, ${what}${period}`;
}

export const twoStepsHref = (link: string) => `/supply-chain/${link}/two-steps`;
/** One record of the path: 1 is the supplier's, 2 the customer's. */
export const stepHref = (link: string, step: 1 | 2) => `${twoStepsHref(link)}/${step}`;
