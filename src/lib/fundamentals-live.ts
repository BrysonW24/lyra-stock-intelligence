/**
 * A name's company figures (board row 631): the newest row the nightly fundamentals worker wrote to
 * `fundamental_snapshots` (Finnhub company profile and basic financials), with where it came from and when.
 *
 * Read only, server side. Units are the worker's (workers/fundamentals_worker/fundamentals_provider.py):
 * market cap in billions of US dollars (left out when nothing says it is in dollars), growth and margins already in percent, ratios as plain numbers.
 * Nothing here is recomputed: the screen formats what was stored.
 */
import { checkedCap, listedInUsd } from '@/lib/market/cap-currency';
import { multiplesSince } from '@/lib/price-context';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface FundamentalsSource {
  name: string;
  url: string | null;
  readAt: string | null;
}

export interface TickerFundamentals {
  symbol: string;
  /** The day the snapshot is for (YYYY-MM-DD). */
  snapshotDate: string;
  marketCapBillions: number | null;
  /** Why the market cap, or every figure a share price sets, is left out, in one sentence. Absent or null when nothing was left out. */
  marketCapNote?: string | null;
  revenueGrowthPct: number | null;
  grossMarginPct: number | null;
  operatingMarginPct: number | null;
  epsGrowthPct: number | null;
  pe: number | null;
  forwardPe: number | null;
  priceToSales: number | null;
  evToEbitda: number | null;
  source: FundamentalsSource | null;
}

export type FundamentalsRead =
  | { status: 'ok'; fundamentals: TickerFundamentals }
  /** The database answered and has no row for the name. */
  | { status: 'none' }
  /** The newest row is too old to show any figure from (`GROWTH_DAYS`). `day` is the day it is for. */
  | { status: 'old'; day: string }
  /** The database could not be read just now. */
  | { status: 'unavailable' }
  /** This copy has no database (Solo): nothing is stored to show. */
  | { status: 'no_database' };

export interface FundamentalsRow {
  symbol?: string | null;
  snapshot_date?: string | null;
  market_cap?: number | string | null;
  revenue_growth_yoy?: number | string | null;
  gross_margin?: number | string | null;
  operating_margin?: number | string | null;
  eps_growth?: number | string | null;
  pe?: number | string | null;
  forward_pe?: number | string | null;
  price_to_sales?: number | string | null;
  ev_to_ebitda?: number | string | null;
  source_name?: string | null;
  source_url?: string | null;
  read_at?: string | null;
}

const COLUMNS =
  'symbol,snapshot_date,market_cap,revenue_growth_yoy,gross_margin,operating_margin,eps_growth,pe,forward_pe,price_to_sales,ev_to_ebitda,source_name,source_url,read_at';

/** numeric columns arrive as strings from PostgREST; anything not a finite number is "not read". */
function num(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const decimal = /^[+-]?(\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.exec(text);
  if (!decimal) return null;
  const n = Number(text);
  // Underflow is missing data. A genuine zero has no nonzero digits before its exponent.
  if (n === 0 && /[1-9]/.test(decimal[1]!)) return null;
  return Number.isFinite(n) ? n : null;
}

/** A link is only kept when it is an https address; a stored source name stands on its own otherwise. */
function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function mapFundamentalsRow(row: FundamentalsRow, listed: Record<string, boolean> = {}): TickerFundamentals | null {
  if (!row.symbol || !row.snapshot_date) return null;
  const day = row.snapshot_date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const cap = checkedCap(row, listed);
  const fundamentals: TickerFundamentals = {
    symbol: row.symbol.toUpperCase(),
    snapshotDate: day,
    marketCapBillions: num(cap.marketCap),
    marketCapNote: cap.note,
    revenueGrowthPct: num(row.revenue_growth_yoy),
    grossMarginPct: num(row.gross_margin),
    operatingMarginPct: num(row.operating_margin),
    epsGrowthPct: num(row.eps_growth),
    pe: num(row.pe),
    forwardPe: num(row.forward_pe),
    priceToSales: num(row.price_to_sales),
    evToEbitda: num(row.ev_to_ebitda),
    source: cap.sourceName ? { name: cap.sourceName, url: safeUrl(row.source_url), readAt: row.read_at ?? null } : null,
  };
  // A row of blanks is not a snapshot: say "none" rather than draw a panel of dashes.
  const figures = [
    fundamentals.marketCapBillions, fundamentals.revenueGrowthPct, fundamentals.grossMarginPct, fundamentals.operatingMarginPct,
    fundamentals.epsGrowthPct, fundamentals.pe, fundamentals.forwardPe, fundamentals.priceToSales, fundamentals.evToEbitda,
  ];
  return figures.some((value) => value !== null) ? fundamentals : null;
}

/** Growth and margins cover a year and change each quarter. Past this the research summary leaves them out too. */
export const GROWTH_DAYS = 120;

/**
 * A share price moves every day, so what one sets is not shown once the row is too old to compare (`multiplesSince`): the panel
 * and the comparison under it stop on the same day. Growth and margins keep their own date, up to `GROWTH_DAYS`.
 */
function withoutOldPrices(f: TickerFundamentals, now: Date): TickerFundamentals {
  if (f.snapshotDate >= multiplesSince(now)) return f;
  const had = [f.marketCapBillions, f.pe, f.forwardPe, f.priceToSales, f.evToEbitda].some((value) => value !== null);
  return {
    ...f, marketCapBillions: null, pe: null, forwardPe: null, priceToSales: null, evToEbitda: null,
    marketCapNote: had ? 'Market cap and price ratios are left out because the last read is more than a week old.' : f.marketCapNote,
  };
}

/** The newest stored snapshot for one name. Never throws: a failure is 'unavailable', never a blank page. */
export async function getTickerFundamentals(symbol: string, now = new Date()): Promise<FundamentalsRead> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: 'no_database' };
  try {
    const { data, error } = await supabase
      .from('fundamental_snapshots')
      .select(COLUMNS)
      .eq('symbol', symbol.toUpperCase())
      .order('snapshot_date', { ascending: false })
      .limit(1);
    if (error) return { status: 'unavailable' };
    const row = (data as FundamentalsRow[] | null)?.[0];
    const fundamentals = row ? mapFundamentalsRow(row, await listedInUsd(supabase, [row])) : null;
    if (!fundamentals) return { status: 'none' };
    const day = fundamentals.snapshotDate;
    if (now.getTime() - Date.parse(day) > GROWTH_DAYS * 86_400_000) return { status: 'old', day };
    return { status: 'ok', fundamentals: withoutOldPrices(fundamentals, now) };
  } catch {
    return { status: 'unavailable' };
  }
}
