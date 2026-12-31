/**
 * What the Rising names list draws of a run, worked out on the server. A stored company is about 8 KB and a run has
 * about 300 of them, so the page is sent each row's words and never the company. An opened name asks for its own
 * (request-name.ts). Words only: every number and the order are the engine's.
 */
import { nameCase } from '@/components/simple/award-text';
import { kindBySlug, kindOfCode } from './industries';
import type { ThemedNames } from './themes';
import type { EmergingWinnerQueue, EmergingWinnerResult, EWGate, EWTheme } from './types';
import { isUnclassified, nameLine, topDriver } from './words';

export interface EWListRow {
  symbol: string;
  /** It passed the risk gates, so it is ranked. */
  surfaced: boolean;
  /**
   * "Company · group" when the scan list knows it, the company alone when a theme's research or the SEC's file does,
   * otherwise the model's type, when it has one. An opened name has its type under Full scorecard.
   */
  line: string | null;
  /**
   * What the chips go by: the industry the SEC has it filed under, as its mark says. In a run from before the job kept
   * industries, the scan's group, then the model's type.
   */
  group: string | null;
  /** The area that did most for a ranked name: "Cash to last: medium". */
  driver: string | null;
  /** The gate a held-back name failed, by its label. */
  gate: string | null;
  /** The slug of the Lyra theme it is in. */
  theme: string | null;
  /** The slug of the industry the SEC has it filed under (industries.ts). Null in runs before the job kept it. */
  kind: string | null;
}

export interface EmergingWinnerList extends Pick<EmergingWinnerQueue, 'generated_at' | 'engine_version' | 'demo' | 'passedOver'> {
  /** The ranked names in the engine's order, then the ones a gate held back. */
  rows: EWListRow[];
  /** What the ranking took into account. */
  rankedBy: string;
  /** The Lyra themes a name of this run is in, the one with most ranked names first. A theme can hold only names a gate held back. */
  themes: EWTheme[];
  /** Some row has nothing under its name, neither a company nor a type, which the page says once. */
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

/** A company's name as filed, for reading: "OKLO INC. /DE/" is "Oklo Inc.", and "D-WAVE" is "D-Wave". */
function filedName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const read = nameCase(name.replace(/\s*[/\\][A-Z]{2,3}[/\\]?\s*$/, ''));
  return read.replace(/\bLTD\b/, 'Ltd').replace(/\b[A-Z]-[a-z]/g, (start) => start.toUpperCase());
}

/** One company as its row draws it. `name` is the scan list's own line for it, `group` the scan's group, and `themed` its theme with the company's name there. */
export function rowOf(d: EmergingWinnerResult, name?: string, group?: string, themed?: { theme: string; company: string }): EWListRow {
  const type = isUnclassified(d.archetype) ? null : d.archetype;
  const company = name ?? themed?.company ?? filedName(d.company?.name);
  const kind = kindOfCode(d.company?.sic);
  return {
    symbol: d.symbol,
    surfaced: d.surfaced,
    line: nameLine(d.archetype, company) ?? null,
    group: kindBySlug(kind)?.label ?? group ?? type,
    driver: d.surfaced ? topDriver(d) : null,
    gate: d.surfaced ? null : (firstFailedGate(d)?.label ?? null),
    theme: themed?.theme ?? null,
    kind,
  };
}

/** How many ranked names each theme has, by its slug. */
export function rankedByTheme(rows: ReadonlyArray<Pick<EWListRow, 'surfaced' | 'theme'>>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { surfaced, theme } of rows) if (surfaced && theme) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  return counts;
}

/** The list of a run. `names` and `groups` are the scan's and `themed` the research's, by ticker: what they hold of other companies stays here. */
export function listOf(run: EmergingWinnerQueue, names: Record<string, string> = {}, groups: Record<string, string> = {}, themed: ThemedNames = { themes: [], names: {} }): EmergingWinnerList {
  const { queue, generated_at, engine_version, demo, passedOver } = run;
  const all = [...queue.filter((r) => r.surfaced), ...queue.filter((r) => !r.surfaced)].map((r) => rowOf(r, names[r.symbol], groups[r.symbol], themed.names[r.symbol]));
  // Once a run has industries the chips are industries alone: a name with none, such as one on the ASX, is under All.
  const rows = all.some(({ kind }) => kind) ? all.map((row) => (row.kind ? row : { ...row, group: null })) : all;
  const ranked = rankedByTheme(rows);
  const held = new Set(rows.map(({ theme }) => theme));
  return {
    generated_at,
    engine_version,
    demo,
    passedOver,
    rows,
    // Array.sort keeps the research's order between two themes with the same count.
    themes: themed.themes.filter(({ slug }) => held.has(slug)).sort((a, b) => (ranked.get(b.slug) ?? 0) - (ranked.get(a.slug) ?? 0)),
    rankedBy: rankedByWords(queue),
    someUntyped: rows.some(({ line }) => line === null),
  };
}
