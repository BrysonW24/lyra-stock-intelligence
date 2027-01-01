import { cache } from 'react';
import { companyOf } from '@/lib/one-company';
import { isAccession } from '@/lib/sec/filing-accession';
import { NO_TABLE, type FilingComparison } from '@/lib/sec/filing-comparison';
import { isFilingDay } from '@/lib/sec/filing-index';
import { READ_MS, client, withTimeout } from '@/lib/sec/filing-summaries';
import { SCANNED_NAMES } from '@/lib/sec/names';

/** A company's newest yearly or quarterly report that was set against the one a year before. */
export interface ComparedReport {
  accession: string;
  form: FilingComparison['form'];
  filed: string;
}

/**
 * The newest report of this company with a comparison to open. Null when there is none; 'unread' when the store did not
 * answer. Only scanned names are compared, so no other name is asked about. Two share classes file one report, which is
 * kept under one of their tickers, so each class asks for both.
 */
export const readNewestCompared = cache(async (symbol: string): Promise<ComparedReport | null | 'unread'> => {
  const names = SCANNED_NAMES.map(([scanned]) => scanned as string);
  const supabase = names.includes(symbol.toUpperCase()) ? client() : null;
  if (!supabase) return null;
  const company = names.filter((name) => companyOf(name) === companyOf(symbol.toUpperCase()));
  try {
    const { data, error } = await withTimeout(
      supabase.from('filing_comparisons').select('accession,form,filed').in('symbol', company).eq('state', 'compared').order('filed', { ascending: false }).order('accession', { ascending: false }).limit(1),
      READ_MS,
    );
    if (error) return NO_TABLE.has(error.code) ? null : 'unread';
    const row = data[0];
    if (!row) return null;
    const { accession, form, filed } = row as Record<string, unknown>;
    if (typeof accession !== 'string' || !isAccession(accession) || (form !== '10-K' && form !== '10-Q') || !isFilingDay(filed)) return 'unread';
    return { accession, form, filed };
  } catch {
    return 'unread';
  }
});
