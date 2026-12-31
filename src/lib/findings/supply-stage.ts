/**
 * How far a supply got, as its source says: planned, agreed, delivered or in use. A plan or a signed deal is never
 * worded as a supply that happened, and a delivery is worded as past, since one delivery does not show a supply today.
 */
export const SUPPLY_STAGES = ['planned', 'agreed', 'delivered', 'in_use'] as const;
export type SupplyStage = (typeof SUPPLY_STAGES)[number];

/** One stage of a supply, from one record. */
export interface SupplyStep {
  stage: SupplyStage;
  /** When the supply is or was due, in the source's own words: "2026 and 2027". Left out when the source gives none. */
  period?: string;
  /** The record that says so. */
  evidenceId: string;
}

const STAGE_WORDS: Record<SupplyStage, string> = {
  planned: 'Planned, not agreed or delivered',
  agreed: 'Agreed, delivery not shown',
  delivered: 'Delivered',
  in_use: 'In use',
};

export function isSupplyStage(value: unknown): value is SupplyStage {
  return SUPPLY_STAGES.some((stage) => stage === value);
}

/** True for a plan or a deal: nothing shows the supply happened. */
export function notYetSupplied(stage: SupplyStage | undefined): boolean {
  return stage === 'planned' || stage === 'agreed';
}

/** "Agreed, delivery not shown · due 2026 and 2027". */
export function stageWords({ stage, period }: { stage: SupplyStage; period?: string }): string {
  if (!period) return STAGE_WORDS[stage];
  return `${STAGE_WORDS[stage]} · ${notYetSupplied(stage) ? 'due' : 'period'} ${period}`;
}

/** The furthest stage any record shows, so a deal later delivered reads as delivered. */
export function furthest(steps: readonly SupplyStep[] | undefined): SupplyStep | undefined {
  return steps?.reduce<SupplyStep | undefined>(
    (best, step) => (!best || SUPPLY_STAGES.indexOf(step.stage) > SUPPLY_STAGES.indexOf(best.stage) ? step : best),
    undefined,
  );
}

/** The verb between two names. With no stage recorded it is the plain one. */
export function supplyVerb(way: 'supplies' | 'supplied-by', stage: SupplyStage | undefined): string {
  if (way === 'supplies') {
    if (!stage) return 'supplies';
    return stage === 'planned' ? 'plans to supply' : stage === 'agreed' ? 'agreed to supply' : 'has supplied';
  }
  if (!stage) return 'is supplied by';
  return notYetSupplied(stage) ? 'is to be supplied by' : 'has been supplied by';
}
