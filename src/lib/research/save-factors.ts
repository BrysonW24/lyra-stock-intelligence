/**
 * Keeps the nine factors of every company as they stood on the day it was assessed (`ranking_factor_days`, migration
 * 166), so the ranking can later be tested on what Lyra knew then. Server only, for the daily job: one call an
 * assessment, with every company in it.
 *
 * The database holds the rules: all nine factors or none, a reason with every missing value, no later change. The first
 * assessment of a day stands, so a job tried again adds only the companies the first try lacked.
 */
import { nyParts } from '@/lib/market-calendar';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { APP_VERSION } from '@/lib/version';

export interface AssessedCompany {
  symbol: string;
  readings: readonly {
    factor: string;
    /** -1 to 1, or null with `missing` saying why. */
    value: number | null;
    /** The source's own day, YYYY-MM-DD. */
    asOf: string | null;
    missing: string | null;
  }[];
}

export type SavedFactors =
  /** `already` counts the companies this day held before. */
  | { status: 'saved'; day: string; added: number; already: number }
  | { status: 'nothing-to-save' | 'no-database' | 'not-applied' }
  /** Nothing is known to be saved. Safe to try again. */
  | { status: 'failed'; reason: string };

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data?: unknown; error: { code?: string } | null }> };

const TIMEOUT_MS = 15_000;
/** PostgREST and Postgres for "no such function": the migration has not been applied. */
const NOT_APPLIED = new Set(['PGRST202', '42883']);

export async function saveFactors(
  companies: readonly AssessedCompany[],
  now: Date,
  client: Rpc | null = createSupabaseAdminClient() as unknown as Rpc | null,
  version: string = APP_VERSION,
): Promise<SavedFactors> {
  if (!companies.length) return { status: 'nothing-to-save' };
  if (!client) return { status: 'no-database' };
  const day = nyParts(now).date;
  const readings = companies.flatMap(({ symbol, readings: own }) =>
    own.map(({ factor, value, asOf, missing }) => ({ symbol, factor, value, source_day: asOf, missing })),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { data, error } = await Promise.race([
      Promise.resolve(client.rpc('save_ranking_factor_day', { assessed_on: day, version, readings })),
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
