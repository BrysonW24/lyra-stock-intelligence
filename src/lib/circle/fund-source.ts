import type { SupabaseLike } from '@/lib/subscribe-store';
import type { Inputs } from './briefing-edition';
import { optional } from './read-sources';

// The morning message must still go out if the optional filings read stalls.
export async function morningFunds(client: SupabaseLike | null, kind: string): Promise<NonNullable<Inputs['funds']>> {
  if (kind !== 'morning' || !client) return [];
  const timeout = new AbortController();
  const id = setTimeout(() => timeout.abort(), 1_500);
  try {
    return await optional<NonNullable<Inputs['funds']>[number]>(client, db =>
      db.from('investor_filings').select('manager_id,period_end,filing_date,form,cik,accession,positions')
        .order('period_end', { ascending: false }).order('manager_id').limit(32).abortSignal(timeout.signal),
    );
  } finally {
    clearTimeout(id);
  }
}
