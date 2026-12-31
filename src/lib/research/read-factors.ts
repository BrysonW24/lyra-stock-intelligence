/**
 * Reads back what save-factors.ts kept: the nine factors of a company as they stood on each day it was assessed
 * (`ranking_factor_days`, migration 166). Server only.
 *
 * A READ THAT FAILED IS NEVER AN EMPTY LIST. `read` with no days means none is saved. Anything else says why there is
 * no answer. A day that is not in the list was not saved, and is never filled in from the days around it.
 */
import type { SupabaseLike } from '@/lib/subscribe-store';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/paging';
import { SAVED_ORDER } from './save-factors';

export type SavedFactor = (typeof SAVED_ORDER)[number];

export interface SavedReading {
  factor: SavedFactor;
  /** -1 to 1, or null with `missing` saying why. Null is never nought. */
  value: number | null;
  missing: 'not-read' | 'not-collected' | 'too-old' | 'not-applicable' | null;
  /** The figures behind the value. Empty when there are none. */
  figures: Record<string, number>;
  source: string;
  /** The day the source's figure was true, YYYY-MM-DD. */
  asOf: string | null;
  /** The day the source made it public. Null when that is not known. */
  publicOn: string | null;
  /** When Lyra read it from the source. Null when that is not known. */
  readAt: string | null;
}

export interface SavedDay {
  symbol: string;
  /** The New York day of the assessment, YYYY-MM-DD, for every company wherever it trades. */
  day: string;
  savedAt: string;
  rulesVersion: string;
  appVersion: string;
  /** Why this day was corrected. Null for the assessment first saved. */
  correction: string | null;
  /** The nine values in the order `rank` weighs them. */
  factors: (number | null)[];
  /** The same nine, with what is behind each. */
  readings: SavedReading[];
}

export type ReadDays =
  | { status: 'read'; days: SavedDay[] }
  /** `not-read`: the database did not answer in full, so nothing is known. */
  | { status: 'no-database' | 'not-applied' | 'not-read' };

export interface ReadOptions {
  /** False gives each day as it was first saved, before any correction. */
  corrected?: boolean;
  client?: SupabaseLike | null;
}

interface Row {
  symbol: string;
  day: string;
  saved_at: string;
  rules_version: string;
  app_version: string;
  correction: string | null;
  factor_values: SavedReading['value'][];
  missing: SavedReading['missing'][];
  source_days: (string | null)[];
  public_days: (string | null)[];
  read_times: (string | null)[];
  figures: Partial<Record<SavedFactor, Record<string, number>>>;
  origin: { sources: string[] };
}

const COLUMNS =
  'symbol,day,saved_at,rules_version,app_version,correction,factor_values,missing,source_days,public_days,read_times,figures,origin:ranking_source_sets(sources)';
/** PostgREST and Postgres for "no such table": the migration has not been applied. */
const NOT_APPLIED = new Set(['PGRST205', '42P01']);

function unpacked(row: Row): SavedDay {
  return {
    symbol: row.symbol,
    day: row.day,
    savedAt: row.saved_at,
    rulesVersion: row.rules_version,
    appVersion: row.app_version,
    correction: row.correction,
    factors: row.factor_values,
    readings: SAVED_ORDER.map((factor, i) => ({
      factor,
      value: row.factor_values[i]!,
      missing: row.missing[i]!,
      figures: row.figures[factor] ?? {},
      source: row.origin.sources[i]!,
      asOf: row.source_days[i]!,
      publicOn: row.public_days[i]!,
      readAt: row.read_times[i]!,
    })),
  };
}

type Query = ReturnType<SupabaseLike['from']>;

/** The rows `narrow` keeps, one a company a day: the newest correction, or the first save. */
async function read(narrow: (query: Query) => Query, { corrected = true, client = createSupabaseAdminClient() as unknown as SupabaseLike | null }: ReadOptions): Promise<ReadDays> {
  if (!client) return { status: 'no-database' };
  let code: string | undefined;
  try {
    const { rows, complete } = await fetchAllRows<Row>(async (from, to) => {
      const query = narrow(client.from('ranking_factor_days').select(COLUMNS));
      const page = await (corrected ? query : query.eq('revision', 0))
        .order('day', { ascending: false })
        .order('symbol')
        .order('revision', { ascending: false })
        .range(from, to);
      code = page.error?.code;
      return page;
    });
    if (!complete) return { status: NOT_APPLIED.has(code ?? '') ? 'not-applied' : 'not-read' };
    // Newest correction first, so the first row met for a company's day is the one to keep.
    return { status: 'read', days: rows.filter((row, i) => row.day !== rows[i - 1]?.day || row.symbol !== rows[i - 1]?.symbol).map(unpacked) };
  } catch {
    return { status: 'not-read' };
  }
}

/** One company's saved days from `from` to `to`, both included, newest first. */
export function readFactorDays(symbol: string, { from, to, ...options }: ReadOptions & { from: string; to?: string }): Promise<ReadDays> {
  return read((query) => {
    const since = query.eq('symbol', symbol.toUpperCase()).gte('day', from);
    return to ? since.lte('day', to) : since;
  }, options);
}

/** Every company saved on one day, each as it was saved: one with nothing read is here too, with its nine reasons. */
export type ReadDay =
  | {
      status: 'read';
      day: string;
      companies: SavedDay[];
      /** The rules every company was assessed by, or null when they are not all the same: such a day cannot be ranked as one. */
      rulesVersion: string | null;
      /** Of the names in `expect`, those this day does not hold. Any at all means a place would be out of too few. */
      lacking: string[];
    }
  /** The database answered, and holds no such day. */
  | { status: 'none-saved' }
  | Exclude<ReadDays, { status: 'read' }>;

/** The newest day saved, or null when none is. */
async function newestDay({ client = createSupabaseAdminClient() as unknown as SupabaseLike | null }: ReadOptions): Promise<{ day: string | null } | Exclude<ReadDays, { status: 'read' }>> {
  if (!client) return { status: 'no-database' };
  try {
    const { data, error } = await client.from('ranking_factor_days').select('day').order('day', { ascending: false }).range(0, 0);
    if (error || !data) return { status: NOT_APPLIED.has(error?.code ?? '') ? 'not-applied' : 'not-read' };
    return { day: (data as { day: string }[])[0]?.day ?? null };
  } catch {
    return { status: 'not-read' };
  }
}

/**
 * Every company of `day`, or of the newest day saved, so each can be placed among the others of that same day. All of
 * them or `not-read`, never a short list. `expect` is the names that should be there, since a day does not know whom it lacks.
 */
export async function readFactorDay({ day, expect = [], ...options }: ReadOptions & { day?: string; expect?: readonly string[] } = {}): Promise<ReadDay> {
  const found = day ? { day } : await newestDay(options);
  if ('status' in found) return found;
  const wanted = found.day;
  if (!wanted) return { status: 'none-saved' };
  const answer = await read((query) => query.eq('day', wanted), options);
  if (answer.status !== 'read') return answer;
  const companies = answer.days;
  if (!companies.length) return { status: 'none-saved' };
  const held = new Set(companies.map((one) => one.symbol));
  const rules = new Set(companies.map((one) => one.rulesVersion));
  return {
    status: 'read',
    day: wanted,
    companies,
    rulesVersion: rules.size === 1 ? companies[0]!.rulesVersion : null,
    lacking: expect.map((symbol) => symbol.toUpperCase()).filter((symbol) => !held.has(symbol)),
  };
}
