/**
 * Keeps the nine factors of every company as they stood on the day it was assessed (`ranking_factor_days`, migration
 * 166), including the ranking and equal-weight shadow scores calculated then, so later code cannot change what the
 * ranking predicted. Server only, for the daily job: one call an
 * assessment, with every company in it, those with no data included.
 *
 * SAVE AFTER NEW YORK CLOSES AND BEFORE MIDNIGHT THERE, on a trading day. The day saved is New York's date of `now`, so a
 * run after midnight is kept under the next day and takes the place of that day's own assessment. A day that was missed
 * stays missing: it is never saved later from newer figures.
 *
 * The database holds the rules: all nine factors, a reason with every missing value, no later change. The first
 * assessment of a day stands, so a job tried again adds only the companies the first try lacked. A correction is a new
 * row beside the first, with `correction` saying why.
 */
import { nyParts } from '@/lib/market-calendar';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { APP_VERSION } from '@/lib/version';
import { predictionSnapshot } from './prediction-snapshot';

/** The order of the nine places in a saved row, which is the order rank.ts weighs them. */
export const SAVED_ORDER = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'] as const;

export interface AssessedCompany {
  symbol: string;
  readings: readonly {
    factor: string;
    /** -1 to 1, or null with `missing` saying why. */
    value: number | null;
    missing: string | null;
    /** The figures behind the value. */
    figures: Record<string, number>;
    source: string;
    /** The day the source's figure was true, YYYY-MM-DD. */
    asOf: string | null;
    /** The day the source made it public. Null when the source does not say, never a guess. */
    publicOn: string | null;
    /** When Lyra read it from the source. Null when that was not kept. */
    readAt: string | null;
  }[];
}

export interface SaveOptions {
  now: Date;
  /** The names of the factor rules and the weights, as in 'factors-1 weights-1'. The test starts again when it changes. */
  rulesVersion: string;
  /** Why saved rows are being corrected, and the New York day they are for. */
  correction?: { day: string; why: string };
  appVersion?: string;
  client?: Rpc | null;
}

export type SavedFactors =
  /** `already` counts the companies this day held before. */
  | { status: 'saved'; day: string; added: number; already: number }
  | { status: 'nothing-to-save' | 'no-database' | 'not-applied' }
  /** Nothing is known to be saved. Safe to try again, unless it was a correction: look first. */
  | { status: 'failed'; reason: string };

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data?: unknown; error: { code?: string } | null }> };

const TIMEOUT_MS = 15_000;
/** PostgREST and Postgres for "no such function": the migration has not been applied. */
const NOT_APPLIED = new Set(['PGRST202', '42883']);

/** One company as the database takes it, or null unless it has each of the nine factors once. */
function packed({ symbol, readings }: AssessedCompany) {
  const inOrder = SAVED_ORDER.flatMap((name) => readings.filter((reading) => reading.factor === name));
  if (readings.length !== SAVED_ORDER.length || inOrder.some((reading, i) => reading.factor !== SAVED_ORDER[i])) return null;
  const factorValues = inOrder.map((reading) => reading.value);
  return {
    symbol,
    factor_values: factorValues,
    missing: inOrder.map((reading) => reading.missing),
    source_days: inOrder.map((reading) => reading.asOf),
    public_days: inOrder.map((reading) => reading.publicOn),
    read_times: inOrder.map((reading) => reading.readAt),
    figures: { ...Object.fromEntries(inOrder.filter((reading) => Object.keys(reading.figures).length).map((reading) => [reading.factor, reading.figures])),
      __predictions: predictionSnapshot(symbol, factorValues) },
    sources: inOrder.map((reading) => reading.source),
  };
}

export async function saveFactors(companies: readonly AssessedCompany[], options: SaveOptions): Promise<SavedFactors> {
  const { now, rulesVersion, correction, appVersion = APP_VERSION, client = createSupabaseAdminClient() as unknown as Rpc | null } = options;
  if (!companies.length) return { status: 'nothing-to-save' };
  if (!client) return { status: 'no-database' };
  const day = correction?.day ?? nyParts(now).date;
  const rows = companies.map(packed);
  if (rows.includes(null)) return { status: 'failed', reason: 'not-nine-factors' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { data, error } = await Promise.race([
      Promise.resolve(client.rpc('save_ranking_factor_day', { assessed_on: day, rules: rulesVersion, app: appVersion, companies: rows, why_corrected: correction?.why ?? null })),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS); }),
    ]);
    if (error) return NOT_APPLIED.has(error.code ?? '') ? { status: 'not-applied' } : { status: 'failed', reason: error.code ?? 'error' };
    if (typeof data !== 'number') return { status: 'failed', reason: 'no-count' };
    return { status: 'saved', day, added: data, already: companies.length - data };
  } catch {
    return { status: 'failed', reason: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}
