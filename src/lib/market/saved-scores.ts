/**
 * The scores kept for each finished day (`radar_score_days`, migration 168), so a day that has been saved keeps one score.
 * The source goes on changing a finished day's volume, and a score worked out again from it moved by five points within
 * ten minutes (1 Jan 2027). SERVER ONLY: the table has no policy, and what leaves here is a ticker's day and its score.
 *
 * With no database, before the migration, or when the read fails, there is no saved score and the one worked out stands.
 */
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** The score by the day it was made from, as the exchange names that day (YYYY-MM-DD). */
export type SavedScores = ReadonlyMap<string, number>;

/** How far back the read shared by every name goes: as far as a list of names asks for. About 1,000 rows for 99 names. */
export const SHARED_DAYS = 14;
const PAGE = 1_000;
/** A saved score never changes, so this only decides how soon a newly saved day is seen. */
const KEEP_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const READ_TIMEOUT_MS = 3_000;
const NONE: SavedScores = new Map();

interface Row { symbol: string; score: number | null; scored_day: string | null }

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Null when it could not be read. A name closed on a New York day is saved twice for one day of its own: the first stands. */
async function read(days: number, symbol?: string): Promise<Map<string, Map<string, number>> | null> {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) return new Map();
    const bySymbol = new Map<string, Map<string, number>>();
    for (let from = 0; ; from += PAGE) {
      const saved = admin.from('radar_score_days').select('symbol, score, scored_day').gte('day', daysAgo(days)).not('score', 'is', null);
      const { data, error } = await (symbol ? saved.eq('symbol', symbol) : saved)
        .order('day').order('symbol').range(from, from + PAGE - 1).abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
      if (error) return null;
      const rows = (data ?? []) as Row[];
      for (const row of rows) {
        if (row.score === null || !row.scored_day) continue;
        const own = bySymbol.get(row.symbol) ?? new Map<string, number>();
        if (!own.has(row.scored_day)) own.set(row.scored_day, row.score);
        bySymbol.set(row.symbol, own);
      }
      if (rows.length < PAGE) return bySymbol;
    }
  } catch {
    return null;
  }
}

type Shared = NonNullable<Awaited<ReturnType<typeof read>>>;
let held: { until: number; scores: Promise<Shared> } | null = null;

/** One read every ten minutes for each running copy of the app, shared by every name. After a failed one the last good answer stands. */
function shared(): Promise<Shared> {
  if (held && Date.now() < held.until) return held.scores;
  const before = held?.scores ?? Promise.resolve<Shared>(new Map());
  const next = { until: Date.now() + KEEP_MS, scores: before };
  next.scores = read(SHARED_DAYS).then((found) => {
    if (found) return found;
    next.until = Date.now() + RETRY_MS;
    return before;
  });
  held = next;
  return next.scores;
}

/** A name's saved scores over the last `days` days. Past the shared read, the name's own older ones are asked for. */
export async function savedScores(symbol: string, days = SHARED_DAYS): Promise<SavedScores> {
  const name = symbol.toUpperCase();
  if (days > SHARED_DAYS) {
    const own = await read(days, name);
    if (own) return own.get(name) ?? NONE;
  }
  return (await shared()).get(name) ?? NONE;
}

export function forgetSavedScoresForTests(): void {
  held = null;
}
