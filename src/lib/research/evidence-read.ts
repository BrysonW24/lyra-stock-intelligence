import { unstable_cache } from 'next/cache';
import { createSupabasePublicClient } from '@/lib/supabase/server';
import { evidenceOf, type Evidence } from './evidence';
import { FACTORS_VERSION, companyFactors, readStoredFactors, type CompanyFactors } from './factors';
import { WEIGHTS_VERSION } from './rank';

/**
 * A place needs every scanned company, which is about 4 MB from the store, and the store allows 5 GB a month. So one
 * assessment serves every reader for twelve hours. Its figures change once a day at most, and each shows its own day.
 */
const KEEP_SECONDS = 12 * 60 * 60;
/** After a failed or part read, how long this server waits before it asks again: short, so Try again soon does. */
const REST_MS = 15_000;

type Assessed = { companies: CompanyFactors[]; whole: boolean };

async function assess(): Promise<Assessed | null> {
  const db = createSupabasePublicClient();
  if (!db) return null;
  const now = new Date();
  const stored = await readStoredFactors(db, now);
  if (!stored?.symbols.length) return null;
  return { companies: companyFactors(stored, now), whole: Object.values(stored).every((part) => part !== null) };
}

let asking: Promise<Assessed | null> | null = null;
let rested: { at: number; result: Assessed | null } | null = null;

export function forgetEvidenceForTests(): void {
  asking = null;
  rested = null;
}

/** Only a whole assessment is kept: with a part unread every company loses that part, so it is shown once and asked again. */
async function keptOrAsked(): Promise<Assessed | null> {
  if (rested && Date.now() - rested.at < REST_MS) return rested.result;
  const run: { result: Assessed | null } = { result: null };
  try {
    const kept = unstable_cache(
      async () => {
        run.result = await assess();
        if (!run.result?.whole) throw new Error('not a whole assessment');
        return run.result;
      },
      ['research-evidence-v1', FACTORS_VERSION, WEIGHTS_VERSION],
      { revalidate: KEEP_SECONDS },
    );
    const result = await kept();
    rested = null;
    return result;
  } catch {
    rested = { at: Date.now(), result: run.result };
    return run.result;
  }
}

/** Every company of the assessment the stock page reads, or null when it is not whole: a place out of a part read would be another place. */
export async function readAssessed(): Promise<readonly CompanyFactors[] | null> {
  asking ??= keptOrAsked().finally(() => { asking = null; });
  const result = await asking;
  return result?.whole && result.companies.length ? result.companies : null;
}

/** One company's evidence; null when it was not among those assessed; 'unread' when the store did not answer. */
export async function readEvidence(symbol: string): Promise<Evidence | null | 'unread'> {
  asking ??= keptOrAsked().finally(() => { asking = null; });
  const result = await asking;
  if (!result || result.companies.every((row) => row.readings.every((reading) => reading.missing === 'not-read'))) return 'unread';
  return evidenceOf(result.companies, symbol);
}
