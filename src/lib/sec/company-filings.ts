/**
 * What one small company filed with the SEC in the 30 days before it was last read. A page never asks the SEC: a job on
 * GitHub asks once a night, only while the variable ENABLE_SMALL_FILINGS is 'true'
 * (workers/filing_summaries/small_companies.py), and saves one row a company in small_cap_source_events. This reads that
 * row, with the time the SEC was asked, so an old list says how old it is.
 */
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { filingCovers, type LiveFiling } from './filings-live';

export type CompanyFiling = Pick<LiveFiling, 'form' | 'filed' | 'covers' | 'url'>;

export type CompanyFilingsRead =
  | { status: 'read'; readAt: string; filings: CompanyFiling[] }
  /** SEC lists no company under the ticker. */
  | { status: 'not-listed'; readAt: string }
  /** SEC's records do not point to one company for the ticker, so nothing is shown. */
  | { status: 'unclear'; readAt: string }
  /** The job has not saved this company yet. */
  | { status: 'not-saved' }
  /** The database did not answer, or what it holds is not what the job writes. */
  | { status: 'unavailable' };

const SAVED = z.object({
  state: z.enum(['listed', 'not-listed', 'unclear']),
  readAt: z.string().datetime({ offset: true }),
  filings: z.array(
    z.object({
      form: z.string().min(1),
      filed: z.string().regex(/^\d{4}-\d\d-\d\d$/),
      items: z.string(),
      url: z.string().startsWith('https://www.sec.gov/'),
    }),
  ),
});

export async function readCompanyFilings(symbol: string): Promise<CompanyFilingsRead> {
  try {
    const client = await createSupabaseServerClient();
    if (!client) return { status: 'not-saved' };
    const { data, error } = await client.from('small_cap_source_events').select('payload').eq('checksum', `sec-filings:${symbol.toUpperCase()}`).maybeSingle();
    if (error) return { status: 'unavailable' };
    if (!data) return { status: 'not-saved' };
    const { state, readAt, filings } = SAVED.parse(data.payload);
    if (state !== 'listed') return { status: state, readAt };
    return { status: 'read', readAt, filings: filings.map(({ form, filed, items, url }) => ({ form, filed, covers: filingCovers(form, items), url })) };
  } catch {
    return { status: 'unavailable' };
  }
}
