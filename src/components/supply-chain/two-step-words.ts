import type { SupplyRecord } from '@/lib/findings/supply-records';
import type { SupplyStage } from '@/lib/findings/supply-stage';

/** The shapes and words of two-steps.ts that a screen in the browser needs. The records themselves are read on the server. */

/** One or two records, in the order the goods go. With two, the first one's customer is the second one's supplier. */
export type SupplyPath = [SupplyRecord] | [SupplyRecord, SupplyRecord];

/** The companies a path names, in order. */
export const namesOf = (path: SupplyPath): string[] => [path[0].supplier, ...path.map((record) => record.customer)];

/** What Lyra's own research holds on a company a record names. Empty for one it has none on, such as a private company. */
export interface KnownCompany {
  symbol?: string;
  whatItDoes?: string;
}
export type Known = Record<string, KnownCompany>;

const SHORT_STAGE: Record<SupplyStage, string> = { planned: 'Planned', agreed: 'Agreed', delivered: 'Delivered', in_use: 'In use' };
/** How far a supply got, in a word or two. A record with no stage says so, so it is never read as a delivery. */
export const shortStage = (stage: SupplyStage | undefined): string => (stage ? SHORT_STAGE[stage] : 'Stage not stated');

export const twoStepsHref = (link: string) => `/supply-chain/${link}/two-steps`;
/** One record of the path, 1 or 2. */
export const stepHref = (link: string, step: number) => `${twoStepsHref(link)}/${step}`;
