import { kindBySlug, kindOfCode } from '@/lib/emerging-winner/industries';
import { FACT_DAYS } from '@/lib/ingestion/company-facts';
import { readIndustries, type IndustryRow } from '@/lib/ingestion/size-rank';
import { NOT_PLACED } from '@/lib/new-evidence';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const DAY_MS = 86_400_000;

/**
 * Each company's industry by its ticker, from the code on its own SEC record, which a daily job already stores. An old read
 * and a code outside every group each say so. A company with no code is left out: it is never given an industry from its theme.
 */
export function industriesOf(rows: readonly IndustryRow[], symbols: readonly string[], now: Date): Record<string, string> {
  const wanted = new Set(symbols);
  return Object.fromEntries(rows.flatMap(({ symbol, value, read_at }): [string, string][] => {
    const code = Number(value?.sic);
    if (!wanted.has(symbol) || !code) return [];
    const age = now.getTime() - Date.parse(read_at);
    if (!(age <= FACT_DAYS * DAY_MS)) return [[symbol, NOT_PLACED.old]];
    return [[symbol, kindBySlug(kindOfCode(code))?.label ?? NOT_PLACED.group]];
  }));
}

/** Null when the codes could not be read, which is not the same as a company having none. 'none' with no database (Solo). Never throws, so a page can pass it on unread. */
export async function readEvidenceIndustries(symbols: readonly string[]): Promise<Record<string, string> | 'none' | null> {
  try {
    const db = await createSupabaseServerClient();
    if (!db) return 'none';
    const rows = await readIndustries(db);
    return rows ? industriesOf(rows, symbols, new Date()) : null;
  } catch {
    return null;
  }
}
