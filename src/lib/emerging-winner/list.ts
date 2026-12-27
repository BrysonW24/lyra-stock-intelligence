/**
 * What the Rising names list draws of a run, worked out on the server. A stored company is about 8 KB and a run has
 * about 300 of them, so the page is sent each row's words and never the company. An opened name asks for its own
 * (request-name.ts). Words only: every number and the order are the engine's.
 */
import type { EmergingWinnerQueue, EmergingWinnerResult, EWGate } from './types';
import { isUnclassified, nameLine, topDriver } from './words';

export interface EWListRow {
  symbol: string;
  /** It passed the risk gates, so it is ranked. */
  surfaced: boolean;
  /** "Company · group" when the scan list knows it, otherwise the model's type, when it has one. */
  line: string | null;
  /** The group that line names, which the chips go by. */
  group: string | null;
  /** The area that did most for a ranked name: "Cash to last: medium". */
  driver: string | null;
  /** The gate a held-back name failed, by its label. */
  gate: string | null;
}

export interface EmergingWinnerList extends Pick<EmergingWinnerQueue, 'generated_at' | 'engine_version' | 'demo' | 'passedOver'> {
  /** The ranked names in the engine's order, then the ones a gate held back. */
  rows: EWListRow[];
  /** What the ranking took into account. */
  rankedBy: string;
  /** The model gave some name no type, which the page says once. */
  someUntyped: boolean;
}

/** The first gate that held a name back: a block is what keeps it out of the queue; with none, the first gate it did not pass. */
function firstFailedGate(d: EmergingWinnerResult): EWGate | null {
  const gates = d.risk?.gates ?? [];
  return gates.find((g) => g.verdict === 'block') ?? gates.find((g) => g.verdict !== 'pass') ?? null;
}

/** What the ranking takes into account, named from the signals the run actually had: one that is "unavailable" is not used, so it is not claimed. */
export function rankedByWords(rows: ReadonlyArray<Pick<EmergingWinnerResult, 'ranking_signals'>>): string {
  const has = (key: string) => rows.some((r) => typeof r.ranking_signals?.[key] === 'number');
  const parts = ['how close the name is to past winners', 'how sure the model is'];
  if (has('catalyst_freshness')) parts.push('how fresh its catalyst is');
  if (has('portfolio_relevance')) parts.push("its place in your book");
  parts.push('its risk checks');
  const last = parts.pop();
  return `Ranked by ${parts.join(', ')} and ${last}.`;
}

/** One company as its row draws it. `name` is the scan list's own line for it, and `group` the scan's group. */
export function rowOf(d: EmergingWinnerResult, name?: string, group?: string): EWListRow {
  return {
    symbol: d.symbol,
    surfaced: d.surfaced,
    line: nameLine(d.archetype, name) ?? null,
    group: group ?? (isUnclassified(d.archetype) ? null : d.archetype),
    driver: d.surfaced ? topDriver(d) : null,
    gate: d.surfaced ? null : (firstFailedGate(d)?.label ?? null),
  };
}

/** The list of a run. `names` and `groups` are the scan's, by ticker: what they hold of other companies stays here. */
export function listOf(run: EmergingWinnerQueue, names: Record<string, string> = {}, groups: Record<string, string> = {}): EmergingWinnerList {
  const { queue, generated_at, engine_version, demo, passedOver } = run;
  return {
    generated_at,
    engine_version,
    demo,
    passedOver,
    rows: [...queue.filter((r) => r.surfaced), ...queue.filter((r) => !r.surfaced)].map((r) => rowOf(r, names[r.symbol], groups[r.symbol])),
    rankedBy: rankedByWords(queue),
    someUntyped: queue.some((r) => isUnclassified(r.archetype)),
  };
}
