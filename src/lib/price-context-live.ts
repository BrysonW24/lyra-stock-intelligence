/** Reads the newest stored price multiples of every scanned name, for priceContext. Stored rows only: no market call. */
import { cacheGet, cacheSet } from '@/lib/cache';
import { plainSourceName } from '@/lib/market/cap-currency';
import { priceContext, type PriceContext, type PriceRow } from '@/lib/price-context';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** v3: older caches already discarded evidence of conflicting same-day rows. */
const CACHE_KEY = 'fundamentals:price-multiples:v3';
/** The rows change once a night. */
const KEEP_SECONDS = 6 * 3_600;
/** A name whose snapshot is older than this has stopped being read, so it is not compared. */
const MAX_AGE_DAYS = 7;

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

/** Null for a name with no figures to compare, and when they could not be read. */
export async function getPriceContext(symbol: string, now = new Date()): Promise<PriceContext | null> {
  try {
    const since = new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10);
    const range = { since, today: now.toISOString().slice(0, 10) };
    // Recheck the stored snapshots when the UTC comparison day turns, even inside the six-hour hold.
    const cacheKey = `${CACHE_KEY}:${range.today}`;
    const cached = await cacheGet<PriceRow[]>(cacheKey);
    if (cached) return priceContext(symbol.toUpperCase(), latestRows(cached, range));
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const { data, error } = await db
      .from('fundamental_snapshots')
      .select('symbol,pe,price_to_sales,snapshot_date,source_name')
      .gte('snapshot_date', since)
      .order('snapshot_date', { ascending: false })
      .limit(1000);
    if (error || !data) return null;
    const rows = newestMultiples(data as Array<Record<string, unknown>>, range);
    if (rows.length) await cacheSet(cacheKey, rows, KEEP_SECONDS);
    return priceContext(symbol.toUpperCase(), rows);
  } catch {
    return null;
  }
}
