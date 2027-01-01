/**
 * Symbols nothing should price any more. A retired ticker can still return a quote - Yahoo serves a
 * different fund under ANSS - so asking the price source is not a safe way to find out.
 *
 * Two sources: the names checked and retired by hand (contracts/ended-listings.json, and all a copy with no
 * database has), and any ticker the database has switched off since.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { ENDED_SYMBOLS } from '@/lib/ended-listings';
import { createHold } from '@/lib/server-hold';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const CACHE_KEY = 'tickers:retired:v1';
const CACHE_SECONDS = 3600;

/** How long this server answers from its own memory. A name switched off shows as retired at most this much later. */
const HELD_SECONDS = 60;
/** How long a page waits for the list, and how long the next ones then go without asking. The names retired by hand still count. */
const LIST_LIMIT_MS = 3_000;
const QUIET_SECONDS = 30;
const held = createHold<string[]>();
let asking: Promise<string[]> | null = null;

/** Null when the list could not be read: that answer is not held, so the next ask tries again. */
async function readSwitchedOff(): Promise<string[] | null> {
  try {
    const admin = createSupabaseAdminClient();
    // With no database nothing is ever switched off, so the store is not asked either.
    if (!admin) return [];
    const hit = await cacheGet<string[]>(CACHE_KEY);
    if (hit) return hit;
    const { data, error } = await admin.from('stock_tickers').select('symbol').eq('is_active', false).limit(1000);
    if (error || !data) return null;
    const symbols = data.map((row) => String(row.symbol).toUpperCase());
    await cacheSet(CACHE_KEY, symbols, CACHE_SECONDS);
    return symbols;
  } catch {
    return null;
  }
}

/** Every page on this server waits on the same read, so one that never ends would hold them all. */
async function withinLimit(read: Promise<string[] | null>): Promise<string[] | null | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), LIST_LIMIT_MS); });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** One page asks about every scanned name, so questions that arrive together share one read. */
async function switchedOff(): Promise<string[]> {
  const kept = held.get(CACHE_KEY);
  if (kept) return kept;
  asking ??= withinLimit(readSwitchedOff())
    .then((symbols) => {
      if (symbols === 'late') held.set(CACHE_KEY, [], QUIET_SECONDS);
      else if (symbols) held.set(CACHE_KEY, symbols, HELD_SECONDS);
      return symbols === 'late' ? [] : symbols ?? [];
    })
    .finally(() => { asking = null; });
  return asking;
}

export async function isRetired(symbol: string): Promise<boolean> {
  const upper = symbol.trim().toUpperCase();
  return ENDED_SYMBOLS.includes(upper) || (await switchedOff()).includes(upper);
}

/** The same test for a page of names: the retired list is read once, not once a name, and not at all for no names. */
export async function retiredAmong(symbols: readonly string[]): Promise<Set<string>> {
  if (symbols.length === 0) return new Set();
  const off = new Set([...ENDED_SYMBOLS, ...(await switchedOff())]);
  return new Set(symbols.filter((symbol) => off.has(symbol.trim().toUpperCase())));
}
