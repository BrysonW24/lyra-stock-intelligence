/**
 * The factor rows Ask ranks from, read from what Lyra stores (research/factors.ts) and kept for a short while: a
 * half a year of closing prices is too much to read again for every question. They are the same rows for every reader of
 * one kind, so nothing of anyone's own is kept. Signed-in and signed-out reads are kept apart, so neither is ever
 * handed what only the other may read.
 *
 * Only a whole read is kept: one with a part missing is answered from, said as missing, and read again next time.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { companyFactors, FACTORS_VERSION, readStoredFactors, type CompanyFactors } from '@/lib/research/factors';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** The recovery score changes each hour and the rest each night, and every answer gives each figure's own day. */
const KEEP_SECONDS = 15 * 60;
/** Longer than this and the reader is told the figures could not be read, not left waiting. */
const WAIT_MS = 20_000;

/**
 * `null`: this deploy keeps no stored figures, so there is nothing to rank from. `'unread'`: they could not be read
 * in time. Otherwise one row a scanned company, ready for `rank`.
 */
export async function readRankingFactors(now: Date, signedIn: boolean): Promise<CompanyFactors[] | 'unread' | null> {
  const db = await createSupabaseServerClient();
  if (!db) return null;
  const key = `ask:ranking:${FACTORS_VERSION}:${signedIn ? 'signed-in' : 'signed-out'}`;
  const kept = await cacheGet<CompanyFactors[]>(key);
  if (kept && kept.length > 0) return kept;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); });
  const stored = await Promise.race([readStoredFactors(db, now).catch(() => null), late]).finally(() => clearTimeout(timer));
  if (!stored) return 'unread';

  const rows = companyFactors(stored, now);
  if (rows.length === 0) return 'unread';
  const whole = Object.values(stored).every((part) => part !== null);
  if (whole) await cacheSet(key, rows, KEEP_SECONDS);
  return rows;
}
