/** Reads the newest stored price multiples of every scanned name, for priceContext. Stored rows only: no market call. */
import { cache } from 'react';
import { cacheGet, cacheSet } from '@/lib/cache';
import { plainSourceName } from '@/lib/market/cap-currency';
import { multiplesSince, priceContext, type PriceContext, type PriceRow } from '@/lib/price-context';
import { priceSpread, type Away, type PriceSpread } from '@/lib/price-spread';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** v3: older caches already discarded evidence of conflicting same-day rows. */
const CACHE_KEY = 'fundamentals:price-multiples:v3';
/** Why a name has no row this week, kept beside the rows and as long. */
const AWAY_KEY = 'fundamentals:price-multiples-away:v1';
/** The rows change once a night. */
const KEEP_SECONDS = 6 * 3_600;

const num = (value: unknown): number | null => {
  const n = value === null || value === undefined || value === '' ? NaN : Number(value);
  return Number.isFinite(n) ? n : null;
};

type DayRange = { since: string; today: string };

/** One vote per symbol. If the latest day disagrees, neither input order nor an older day can resolve it. */
function latestRows(rows: readonly PriceRow[], range?: DayRange): PriceRow[] {
  const latest = new Map<string, PriceRow>();
  const disputed = new Set<string>();
  for (const row of rows) {
    const day = row.asOf ?? '';
    // Date.parse alone accepts 30 February and rolls it into March.
    if (day && (!/^\d{4}-\d\d-\d\d$/.test(day) || new Date(day).toJSON()?.slice(0, 10) !== day)) continue;
    if (range && (!day || day < range.since || day > range.today)) continue;
    const symbol = row.symbol.toUpperCase();
    const previous = latest.get(symbol);
    if (!previous || day > (previous.asOf ?? '')) {
      latest.set(symbol, { ...row, symbol });
      disputed.delete(symbol);
    } else if (day === (previous.asOf ?? '') &&
      (row.pe !== previous.pe || row.priceToSales !== previous.priceToSales || row.source !== previous.source)) {
      disputed.add(symbol);
    }
  }
  return [...latest.values()].filter(row => !disputed.has(row.symbol));
}

/** Keep undated legacy rows for callers without a comparison window. */
export function newestMultiples(rows: ReadonlyArray<{ symbol?: unknown; pe?: unknown; price_to_sales?: unknown; snapshot_date?: unknown; source_name?: unknown }>, range?: DayRange): PriceRow[] {
  const scanned = new Set(SCANNED_NAMES.map(([symbol]) => symbol));
  const mapped: PriceRow[] = [];
  for (const row of rows) {
    const symbol = String(row.symbol ?? '').toUpperCase();
    if (!scanned.has(symbol)) continue;
    const date = row.snapshot_date;
    // A snapshot can carry an ISO timestamp. Use its stated calendar day, independent of host timezone.
    if (date != null && typeof date !== 'string') continue;
    if (typeof date === 'string' && date.length !== 10 &&
        (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d/.test(date) || !Number.isFinite(Date.parse(date)))) continue;
    const asOf = typeof date === 'string' ? date.slice(0, 10) : undefined;
    const source = plainSourceName(row.source_name)?.slice(0, 80) ?? '';
    mapped.push({ symbol, pe: num(row.pe), priceToSales: num(row.price_to_sales), ...(asOf ? { asOf } : {}), ...(source ? { source } : {}) });
  }
  return latestRows(mapped, range);
}

const comparedDays = (now: Date): DayRange => ({ since: multiplesSince(now), today: now.toISOString().slice(0, 10) });

/** Every scanned name's newest row of the last week. Null when they could not be read. `again` passes over the kept rows. */
async function readMultiples(range: DayRange, again = false): Promise<PriceRow[] | null> {
  // Recheck the stored snapshots when the UTC comparison day turns, even inside the six-hour hold.
  const cacheKey = `${CACHE_KEY}:${range.today}`;
  const cached = again ? null : await cacheGet<PriceRow[]>(cacheKey);
  if (cached) return latestRows(cached, range);
  const db = await createSupabaseServerClient();
  if (!db) return null;
  const { data, error } = await db
    .from('fundamental_snapshots')
    .select('symbol,pe,price_to_sales,snapshot_date,source_name')
    .gte('snapshot_date', range.since)
    .order('snapshot_date', { ascending: false })
    .limit(1000);
  if (error || !data) return null;
  const rows = newestMultiples(data as Array<Record<string, unknown>>, range);
  if (rows.length) await cacheSet(cacheKey, rows, KEEP_SECONDS);
  return rows;
}

/** Null for a name with no figures to compare, and when they could not be read. */
export async function getPriceContext(symbol: string, now = new Date()): Promise<PriceContext | null> {
  try {
    const rows = await readMultiples(comparedDays(now));
    return rows ? priceContext(symbol.toUpperCase(), rows) : null;
  } catch {
    return null;
  }
}

const SCANNED: readonly string[] = SCANNED_NAMES.map(([symbol]) => symbol);
/** Whether a name is one of those compared. Any other has no card, and nothing holds a place for one. */
export const isCompared = (symbol: string) => SCANNED.includes(symbol.toUpperCase());

/**
 * Which of the names with no row this week have an older one. Each round asks again for the names not yet found, since one
 * answer holds at most 1,000 rows. Null when that could not be settled, so a count is never a guess. `behind` when a name does
 * have a row this week: the nightly job stored it after `rows` were kept, so they are out of date. Neither is kept.
 */
async function readAway(rows: readonly PriceRow[], range: DayRange): Promise<Away | 'behind' | null> {
  const cacheKey = `${AWAY_KEY}:${range.today}`;
  const have = new Set(rows.map((row) => row.symbol));
  const missing = SCANNED.filter((symbol) => !have.has(symbol));
  if (missing.length === 0) return {};
  const cached = await cacheGet<Away>(cacheKey);
  if (cached) return cached;
  const db = await createSupabaseServerClient();
  if (!db) return null;
  const away: Record<string, 'old'> = {};
  for (let round = 0; round < 5; round += 1) {
    const { data, error } = await db
      .from('fundamental_snapshots')
      .select('symbol,snapshot_date')
      .in('symbol', missing.filter((symbol) => !away[symbol]))
      .lte('snapshot_date', range.today)
      .order('snapshot_date', { ascending: false })
      .limit(1000);
    if (error || !data) return null;
    const found = data as Array<{ symbol: string; snapshot_date: string }>;
    if (found.some((row) => String(row.snapshot_date).slice(0, 10) >= range.since)) return 'behind';
    for (const row of found) away[row.symbol] = 'old';
    if (data.length < 1000 || missing.every((symbol) => away[symbol])) {
      await cacheSet(cacheKey, away, KEEP_SECONDS);
      return away;
    }
  }
  return null;
}

export type SpreadAnswer = { state: 'ready'; spread: PriceSpread } | { state: 'no-figure' } | { state: 'failed' };

/** The company's price among the others, with who is left out. */
export async function readPriceSpread(symbol: string, now = new Date()): Promise<SpreadAnswer> {
  try {
    const range = comparedDays(now);
    let rows = await readMultiples(range);
    let away = rows ? await readAway(rows, range) : null;
    if (away === 'behind') {
      rows = await readMultiples(range, true);
      away = rows ? await readAway(rows, range) : null;
    }
    if (!rows || !away || away === 'behind') return { state: 'failed' };
    const spread = priceSpread(symbol.toUpperCase(), rows, away, SCANNED);
    return spread ? { state: 'ready', spread } : { state: 'no-figure' };
  } catch {
    return { state: 'failed' };
  }
}

/** Read once for a page: a phone's copy of the card and a laptop's ask for the same answer. */
export const getPriceSpread = cache((symbol: string) => readPriceSpread(symbol));
