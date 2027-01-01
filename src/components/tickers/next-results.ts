/**
 * The Next results row of "How it makes money" (mockups/ticker-v3.html, frame 1d): the day the company next reports,
 * as Yahoo Finance has it, kept each night by workers/dividends/next_results.py (migration 160). The day is New
 * York's: results after the close there come out the next morning in Sydney. An estimated day says "About" and whose
 * estimate it is. With no day ahead known the row is left out, as the drawing's notes ask.
 */
import { cache } from 'react';
import { env } from '@/lib/env';
import { dayLabel, localDayIso, noYear } from '@/lib/local-day';
import { isTickerSymbol } from '@/lib/recent-tickers';

export interface StoredResults {
  results_date: string | null;
  is_estimate: boolean;
  read_at: string;
}

export interface NextResultsRow {
  value?: string;
  second?: string;
  /** The card's own line on where the day is from; absent when none is shown. */
  source?: string;
}

/** The two quarters the card sets side by side. */
type Quarter = { periodEnd: string; beforeEnd: string };

const DAY_MS = 86_400_000;
/** A nightly read older than this is not shown as what is due: a company can move its day. */
const FRESH_DAYS = 7;
/** A quarter's results come well inside this. Longer means the newest quarter was reported, and its filing is not in yet. */
const REPORTS_WITHIN_DAYS = 92;

/** The last day of a month, with the month counted from 1. */
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

/**
 * The end of the quarter that comes next, for a company whose quarters end with the month. Null for one whose quarters
 * end on a weekday (Apple's, on a Saturday), as its next end cannot be worked out. Two ends a year apart are asked for,
 * since a Saturday is now and then the last day of a month.
 */
function nextQuarterEnd({ periodEnd, beforeEnd }: Quarter): string | null {
  const endsWithTheMonth = [periodEnd, beforeEnd].every((day) => day === monthEnd(Number(day.slice(0, 4)), Number(day.slice(5, 7))));
  return endsWithTheMonth ? monthEnd(Number(periodEnd.slice(0, 4)), Number(periodEnd.slice(5, 7)) + 3) : null;
}

/** The row for a read that has already happened. `stored` is null when the read failed, and undefined when there is nothing to read. */
export function nextResultsRow(stored: StoredResults | null | undefined, quarter: Quarter | null, now: Date = new Date()): NextResultsRow | undefined {
  if (stored === null) return { second: 'Not read just now' };
  const day = stored?.results_date;
  if (!stored || !day || day < localDayIso(now, 'America/New_York')) return undefined;
  const readDay = dayLabel(localDayIso(new Date(stored.read_at), 'Australia/Sydney'));
  if (now.getTime() - Date.parse(stored.read_at) > FRESH_DAYS * DAY_MS) return { second: `Not read since ${readDay}` };
  const end = quarter && nextQuarterEnd(quarter);
  const after = end ? (Date.parse(day) - Date.parse(end)) / DAY_MS : 0;
  const period = end && after > 0 && after <= REPORTS_WITHIN_DAYS ? `Quarter to ${noYear(end)}` : null;
  const estimate = stored.is_estimate ? "Yahoo's estimate" : null;
  return {
    value: `${estimate ? 'About ' : ''}${noYear(day)}`,
    second: [period, estimate].filter(Boolean).join(', ') || undefined,
    source: `Next results: Yahoo Finance, read ${readDay}, by the day in New York.`,
  };
}

/** How long the card's own figures may wait for this one row. */
const WAIT_MS = 1_500;
/** PostgREST's word for a table that is not there: migration 160 is applied by hand, so that is "none yet". */
const NO_TABLE = 'PGRST205';

/** Null when the read failed. Undefined when there is no database, no table yet, or no row for the name. */
export async function readNextResults(
  symbol: string,
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = env.NEXT_PUBLIC_SUPABASE_URL,
  key: string | undefined = env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
): Promise<StoredResults | null | undefined> {
  if (!url || !key || !isTickerSymbol(symbol)) return undefined;
  try {
    const res = await fetchImpl(`${url}/rest/v1/next_results?select=results_date,is_estimate,read_at&symbol=eq.${encodeURIComponent(symbol)}&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!res.ok) return ((await res.json()) as { code?: string }).code === NO_TABLE ? undefined : null;
    return ((await res.json()) as StoredResults[])[0];
  } catch {
    return null;
  }
}

/** The stored day, read once a page view: the price card and "How it makes money" both say it, so they cannot disagree. */
export const nextResultsOnce = cache((symbol: string) => readNextResults(symbol));
