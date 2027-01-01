/**
 * TypeScript shape of an Emerging Winner Engine result - mirrors EmergingWinnerResult.to_dict() in
 * workers/emerging_winner/engine.py. The Python worker computes every number and persists it to the
 * immutable ledger (migration 056); the frontend only reads and renders. Keep this in lockstep with
 * the Python to_dict() (add a field there -> add it here).
 */

export interface EWContribution {
  domain: string;
  label: string;
  contribution: number;
}

export interface EWSubSignal {
  name: string;
  // Most sub-signals are numeric, but a few are categorical (e.g. volume_state "accumulation",
  // macro_regime_fit "risk_on"), so the raw value can be a string.
  value: number | string | null;
  score: number | null;
}

export interface EWDomain {
  key: string;
  label: string;
  score: number | null;
  coverage: 'full' | 'partial' | 'unavailable';
  reason: string;
  subsignals: EWSubSignal[];
}

export interface EWAnalogueMatch {
  name: string;
  archetype: string;
  era: string;
  label: 'winner' | 'failure';
  similarity: number;
}

export interface EWAnalogues {
  nearest_winners: EWAnalogueMatch[];
  nearest_failures: EWAnalogueMatch[];
  winner_similarity: number;
  failure_similarity: number;
  winner_failure_ratio: number;
  present_that_winners_had: string[];
  missing_vs_top_winner: string[];
  provenance: string;
}

export interface EWDistribution {
  p_2x_12m: number;
  p_2x_24m: number;
  p_5x_36m: number;
  p_10x_60m: number;
  p_ruin: number;
  survivability: string;
  expected_time_to_catalyst_months: number;
  expected_max_drawdown_pct: number;
  provenance: string;
}

export interface EWGate {
  key: string;
  label: string;
  verdict: 'pass' | 'review' | 'block' | 'insufficient';
  penalty: number;
  reasons: string[];
}

export interface EWRisk {
  verdict: 'pass' | 'review' | 'block';
  penalty: number;
  blocked: boolean;
  gates: EWGate[];
}

export interface EWTiming {
  timing_state: string;
  timing_score: number | null;
  catalyst_window: string;
  network_state: string;
  network_score: number | null;
  network_notes: string[];
  challenger_note: string;
  provenance: string;
}

export interface EmergingWinnerResult {
  symbol: string;
  engine_version: string;
  generated_at: string;
  winner_similarity: number;
  probability: number;
  ordinal_stage: number;
  stage_label: string;
  confidence: string;
  completeness: number;
  archetype: string;
  archetype_confidence: string;
  /** Real market cap in USD when the feature source supplied one; null = not sourced (never a guess). */
  market_cap: number | null;
  domain_composite: number;
  present_traits: string[];
  strongest_domains: string[];
  weakest_domains: string[];
  missing_domains: string[];
  contributions: EWContribution[];
  /** How the contributions were worked out. 2 and up: signs are right and the parts sum to the score's distance from
   *  the model's start. Absent (runs before 21 Dec 2026): directions could be backwards, so do not show them. */
  explanation_version?: number;
  domains: EWDomain[];
  analogues: EWAnalogues;
  outcome_distribution: EWDistribution;
  risk: EWRisk;
  priority_score: number;
  action: string;
  // Signals may carry the literal sentinel 'unavailable' when a pipeline does not supply an optional
  // input (news attention / portfolio relevance) - the ranker renormalises rather than fabricating a
  // neutral value, and the sentinel is part of the persisted ledger payload contract.
  ranking_signals: Record<string, number | "unavailable">;
  surfaced: boolean;
  timing_state: string;
  timing: EWTiming;
  risks: string[];
  /** Open-market Form 4 transactions read by the live worker, omitted in older predictions. */
  insider_filings?: {
    filed: string;
    url: string;
    read_at: string | null;
    transactions: { date: string | null; side: 'buy' | 'sell'; shares: number; price_usd: number; value_usd: number }[];
  }[] | null;
  /** Form 4 filings in the 90-day window the scan did not read: 0 = it read them all. Omitted in older predictions. */
  insider_filings_not_read?: number | null;
  /** Grants, exercises, tax withholding and gifts in the filings read: never trades, never scored. Omitted in older predictions. */
  insider_other?: { filed: string; url: string; date: string | null; code: string; direction: 'in' | 'out' | null; shares: number | null }[] | null;
  /** Filings the scan read before it kept those lines, so what they held is not known. */
  insider_other_not_kept?: number | null;
  /** The company as the SEC has it on file, never scored. Null for a name that files elsewhere; omitted in older predictions. */
  company?: EWFiledCompany | null;
}

/** Only what the file holds: `industry` is the SEC's own words for the code `sic`, and `exchange` the SEC's word for the exchange. */
export interface EWFiledCompany {
  name?: string;
  sic?: number;
  industry?: string;
  exchange?: string;
}

/** A Lyra theme a name is in: its name as Themes writes it, and the short word a chip or a tag has room for. */
export interface EWTheme {
  slug: string;
  name: string;
  label: string;
}

/** What a company does and where it is listed, in stored words, with where they are from. */
export interface EWAbout {
  text: string;
  /** Null for a market the page has no words for. */
  listed: string | null;
  source: string;
  /** The page those words are from, where there is one. */
  href?: string;
}

/** What the Model Lab counts a company by before a run starts, sent in place of the whole company. */
export interface EWCompanyFacts {
  symbol: string;
  archetype: string;
  market_cap: number | null;
  /** Whether a risk gate stopped it, or null where the stored company does not say. */
  blocked: boolean | null;
}

export interface EmergingWinnerQueue {
  queue: EmergingWinnerResult[];
  generated_at: string | null;
  engine_version: string;
  demo: boolean;
  /** Live mode only: the ledger read failed, so `queue` is empty. */
  unavailable?: boolean;
  /**
   * Live mode only: there is no run to show, and `queue` is empty. `no_run` = the model has never logged
   * a run; `unfinished` = none of the recent runs has a complete result (the newest started at `runAt`).
   * A run with no rows is never read as "ranked nobody": it looks the same as one just started or one
   * that died, so it counts as unfinished. /emerging-winners says which; the Model Lab reads the
   * illustrative set on its own. `stopped` = the model failed its test on live picks (the day is `on`), so it lists
   * nobody until the owner decides.
   */
  empty?: { reason: 'no_run' } | { reason: 'unfinished'; runAt: string } | { reason: 'stopped'; on: string };
  /** Live mode only: a newer run (started `runAt`) had no complete result, so this queue is the finished run before it. */
  passedOver?: { runAt: string };
  /**
   * The Model Lab's page only: this run's companies are still on the server, so `queue` is empty, and these are the
   * few facts the page counts them by. The rest is asked for when a run starts. Never read as a run of nobody.
   */
  waiting?: { companies: EWCompanyFacts[] };
  note: string;
}
