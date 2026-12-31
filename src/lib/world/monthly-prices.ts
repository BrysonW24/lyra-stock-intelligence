/**
 * Prices for the four materials with no future Lyra can read: lithium, uranium, nickel and rare earths.
 * Each is the month's average the International Monetary Fund publishes in its Primary Commodity Prices,
 * a free, open dataset whose terms ask that it is named and linked wherever it is shown. A month's average
 * is not a close, so it is its own shape and never sits among the recorded closes.
 *
 * One request reads all four. A read is kept: used as it is for six hours, and after that only for what the IMF
 * does not answer or leaves out, which is still true because every figure carries its month. With no kept copy the
 * read is 'failed' and the page says so. The copy also holds its earlier readings, so a read as of an earlier moment
 * gives the prices as they stood before a revision. No database gives 'none', as commodity-prices.ts does.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { MONTHLY_SERIES } from '@/lib/commodities';
import { periodsApart } from '@/lib/economy/period';
import { env } from '@/lib/env';

export interface MonthlyPrice {
  /** The month's average, in US dollars. */
  price: number;
  /** The change from the month before, in percent. Null when that month is not there: never a made-up 0. */
  monthPct: number | null;
  /** The month averaged, "2026-11". */
  month: string;
  /** What one price buys: "tonne", "pound". */
  per: string;
  /** The product priced, where it is one form of the material and not the whole of it. */
  product?: string;
}

export type MonthlyPrices =
  | { status: 'none' }
  | { status: 'failed' }
  /** Keyed by the material's name in content/commodities.jsonl. */
  | { status: 'ok'; prices: Record<string, MonthlyPrice> };

const DATA_URL = `https://api.imf.org/external/sdmx/2.1/data/IMF.RES,PCPS/G001.${Object.values(MONTHLY_SERIES)
  .map((series) => series.code)
  .join('+')}.USD.M?lastNObservations=3`;
// Older versions could stamp today's undated revision with an arbitrary earlier request time.
const CACHE_KEY = 'commodities:imf-monthly:v3';
const FRESH_MS = 6 * 60 * 60 * 1000;
const KEPT_SECONDS = 120 * 24 * 60 * 60;
const TIMEOUT_MS = 6_000;
/** After a failed read the IMF is not asked again for this long, so an outage does not hold up every page. */
const FAILURE_MEMORY_MS = 5 * 60 * 1000;
let failedUntil = 0;

/** Tests only: a failure in one case must not answer for the next. */
export function resetMonthlyPricesForTests(): void {
  failedUntil = 0;
}
/** A month is published about six weeks after it starts; one older than this is a series that has stopped. */
const MAX_MONTHS_OLD = 4;

const COLUMNS = ['COUNTRY', 'INDICATOR', 'DATA_TRANSFORMATION', 'FREQUENCY', 'TIME_PERIOD', 'OBS_VALUE', 'SCALE'] as const;

interface MonthRow {
  code: string;
  /** "2026-11" */
  month: string;
  price: number;
}

// A blank in a row for this exact series and period takes precedence over a kept price.
// It cannot be quoted, but it must participate in the same reconciliation as a revision.
type Observation = Omit<MonthRow, 'price'> & { price: number | null };

interface Reading {
  readAt: number;
  rows: Observation[];
}

interface Stored extends Reading {
  /** When these same rows were first read. Absent on a copy stored before it was kept. */
  since?: number;
  /** The readings a revision replaced, newest first, each with when it was first made. */
  earlier?: Reading[];
}

/** The IMF adds or revises about once a month, so this is well past the 120 days a copy lasts. */
const MOST_EARLIER = 24;

/** The rows as Lyra held them at an instant. Null when nothing had been read by then. */
function heldAt(stored: Stored, atMs: number): Reading | null {
  if (stored.readAt <= atMs) return stored;
  if (stored.since !== undefined && stored.since <= atMs) return { readAt: stored.since, rows: stored.rows };
  return stored.earlier?.find((reading) => reading.readAt <= atMs) ?? null;
}

const sameRows = (a: Observation[], b: Observation[]) => {
  const words = (rows: Observation[]) => rows.map((row) => `${row.code} ${row.month} ${row.price}`).sort().join('|');
  return words(a) === words(b);
};

/** A new reading with its dates, and the reading it replaces when the two differ. */
function dated(before: Stored | null, rows: Observation[], readAt: number): Stored {
  if (!before) return { readAt, rows, since: readAt };
  const since = before.since ?? before.readAt;
  if (sameRows(before.rows, rows)) return { ...before, readAt, rows, since };
  return { readAt, rows, since: readAt, earlier: [{ readAt: since, rows: before.rows }, ...(before.earlier ?? [])].slice(0, MOST_EARLIER) };
}

/** A quoted blank is still a supplied value. Commas and line breaks in a description
 * belong to that field, so they cannot shift the price or its scale into another column. */
function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  let row: string[] = [];
  for (;;) {
    const start = cell.lastIndex;
    const match = cell.exec(csv);
    if (!match) {
      // An incomplete or malformed field cannot withdraw a price.
      const end = csv.indexOf('\n', start);
      if (end === -1) break;
      cell.lastIndex = end + 1;
      row = [];
      continue;
    }
    row.push(match[1] === undefined ? match[2]! : match[1].replace(/""/g, '"'));
    if (match[3] === ',') continue;
    rows.push(row);
    if (!match[3]) break;
    row = [];
  }
  return rows;
}

function observations(csv: string): Observation[] {
  const [header, ...rows] = csvRows(csv.replace(/^\uFEFF/, ''));
  if (!header) return [];
  const at = COLUMNS.map((name) => header.indexOf(name));
  if (at.includes(-1)) return [];
  return rows.flatMap((cells) => {
    if (at.some((index) => index >= cells.length)) return [];
    const [country, code, currency, frequency, period, value, scale] = at.map((index) => cells[index] ?? '') as [string, string, string, string, string, string, string];
    const month = /^(\d{4})-M(0[1-9]|1[0-2])$/.exec(period);
    if (country !== 'G001' || currency !== 'USD' || frequency !== 'M' || scale !== '0' || !month) return [];
    const price = value.trim() === '' ? null : Number(value);
    if (price !== null && (!Number.isFinite(price) || price <= 0)) return [];
    return [{ code, month: `${month[1]}-${month[2]}`, price }];
  });
}

export function parseMonthRows(csv: string): MonthRow[] {
  return observations(csv).filter((row): row is MonthRow => row.price !== null);
}

/** A newer reply replaces all rows for each month it supplies. Within a reply no row has priority. */
function merged(kept: Observation[], read: Observation[]): Observation[] {
  const key = (row: Observation) => `${row.code} ${row.month}`;
  const replaced = new Set(read.map(key));
  return [...kept.filter((row) => !replaced.has(key(row))), ...read];
}

function pricesFrom(rows: Observation[], thisMonth: string): Record<string, MonthlyPrice> {
  const prices: Record<string, MonthlyPrice> = {};
  for (const [name, { code, per, product }] of Object.entries(MONTHLY_SERIES)) {
    // A conflicting month keeps its place. Removing it would promote an older price to latest.
    const months = new Map<string, number | null>();
    for (const row of rows) {
      if (row.code !== code) continue;
      const seen = months.get(row.month);
      months.set(row.month, seen === undefined || seen === row.price ? row.price : null);
    }
    const [month, before] = [...months.keys()].sort().reverse();
    if (!month || (periodsApart(month, thisMonth) ?? Infinity) > MAX_MONTHS_OLD) continue;
    const price = months.get(month);
    if (typeof price !== 'number') continue;
    const previous = before && periodsApart(before, month) === 1 ? months.get(before) : null;
    const monthPct = typeof previous !== 'number' ? null : (price / previous - 1) * 100;
    prices[name] = { price, monthPct, month, per, ...(product ? { product } : {}) };
  }
  return prices;
}

export async function readMonthlyPrices(
  nowMs?: number,
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = env.NEXT_PUBLIC_SUPABASE_URL,
  key: string | undefined = env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
): Promise<MonthlyPrices> {
  if (!url || !key) return { status: 'none' };
  const requestedAt = Date.now();
  nowMs ??= requestedAt;
  if (!Number.isFinite(new Date(nowMs).getTime())) return { status: 'failed' };
  // Apply the reader's clock before selection and storage. A future row cannot become
  // a published value merely because the month turns while this reply is cached.
  const thisMonth = new Date(nowMs).toISOString().slice(0, 7);
  const eligible = (row: Observation) => /^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) && row.month <= thisMonth;
  const stored = await cacheGet<Stored>(CACHE_KEY);
  // A copy from after this very request is a wrong clock. Neither trust it nor write over it.
  if (stored && (!Number.isFinite(stored.readAt) || (stored.readAt > nowMs && nowMs >= requestedAt))) return { status: 'failed' };
  // A revision may change an older month, and the feed has no historical vintage selector. So an earlier
  // moment gets the reading Lyra had made by then, or nothing: never a later copy.
  const then = stored && heldAt(stored, nowMs);
  const kept = then && { ...then, rows: then.rows.filter(eligible) };
  const fallback = (): MonthlyPrices => (kept ? { status: 'ok', prices: pricesFrom(kept.rows, thisMonth) } : { status: 'failed' });
  // A current download cannot fill a historical cache miss or refresh a past snapshot.
  if (nowMs < requestedAt) return fallback();
  if ((kept && nowMs - kept.readAt < FRESH_MS) || nowMs < failedUntil) return fallback();
  try {
    const res = await fetchImpl(DATA_URL, { headers: { Accept: 'text/csv' }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`IMF prices HTTP ${res.status}`);
    const read = observations(await res.text()).filter(eligible);
    if (read.length === 0) throw new Error('IMF prices: nothing readable');
    const rows = merged(kept?.rows ?? [], read);
    await cacheSet(CACHE_KEY, dated(stored, rows, Date.now()), KEPT_SECONDS);
    return { status: 'ok', prices: pricesFrom(rows, thisMonth) };
  } catch {
    failedUntil = nowMs + FAILURE_MEMORY_MS;
    return fallback();
  }
}
