/**
 * The insider trades the morning job saved, for every page that shows them. While ENABLE_SAVED_INSIDER_TRADES is 'true'
 * the app reads these and never asks SEC for a Form 4; while it is not, nothing here runs (./form4.ts).
 *
 * The insider purchases job saves them from the documents it reads anyway (workers/insider_buys/saved_trades.py), switched
 * by a GitHub variable of the same name: one row a company in small_cap_source_events, `checksum` "sec-insider-trades:" and
 * the ticker. Turn the job on first and let it save, then the app.
 *
 * Kept apart: trades saved, none of a company's filings saved, SEC pointing to no one company, and a database that did
 * not answer, which is a throw.
 */
import { z } from 'zod';
import { keptRead } from '@/lib/reads/kept-read';
import { createSupabasePublicClient } from '@/lib/supabase/server';
import type { Form4Read } from './form4';

export const savedTradesOn = (): boolean => process.env.ENABLE_SAVED_INSIDER_TRADES?.trim() === 'true';

const TRY_MS = 3_000;
const FRESH_MS = 10 * 60_000;
/** The job runs five mornings a week. Past a week its "last 90 days" is no longer true, and it counts as not saved. */
const MAX_AGE_MS = 7 * 86_400_000;

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const trade = z.object({ date: z.string().nullable(), side: z.enum(['buy', 'sell']), shares: z.number(), price_usd: z.number(), value_usd: z.number() });
const filing = z.object({ filed: day, url: z.string().url().startsWith('https://www.sec.gov/'), read_at: z.string().datetime({ offset: true }), transactions: z.array(trade) });
const readAt = z.string().datetime({ offset: true });
const row = z.discriminatedUnion('state', [
  z.object({ state: z.literal('listed'), readAt, window: z.number().int().nonnegative(), filings: z.array(filing) }),
  z.object({ state: z.literal('not-listed'), readAt }),
  z.object({ state: z.literal('unclear'), readAt }),
]);

/** "None saved" is not kept: the job may be saving it now. */
const saved = keptRead<z.infer<typeof row> | null>({ freshMs: FRESH_MS, keep: (value) => value !== null });

/** `ticker` as SEC spells it (`secTicker`). */
export async function savedTradesOf(ticker: string, nowMs = Date.now()): Promise<Form4Read> {
  const client = createSupabasePublicClient();
  if (!client) return { status: 'not-saved' };
  const answer = await saved.ask(async () => {
    const { data, error } = await client
      .from('small_cap_source_events')
      .select('payload')
      .eq('checksum', `sec-insider-trades:${ticker}`)
      .limit(1)
      .abortSignal(AbortSignal.timeout(TRY_MS));
    if (error) throw new Error('the saved insider trades were not read');
    return data[0] ? row.parse(data[0].payload) : null;
  }, { now: nowMs, key: ticker });
  if (answer.status === 'failed') throw new Error('the saved insider trades were not read');
  const kept = answer.value;
  if (!kept || nowMs - Date.parse(kept.readAt) >= MAX_AGE_MS) return { status: 'not-saved' };
  if (kept.state !== 'listed') return { status: kept.state === 'unclear' ? 'unclear' : 'not-us' };
  // Filings SEC lists and none of them saved is not a company whose insiders did nothing.
  if (kept.window > 0 && kept.filings.length === 0) return { status: 'not-saved' };
  return {
    status: 'available',
    readAt: kept.readAt,
    filings: kept.filings.filter(({ transactions }) => transactions.length > 0),
    filingsInWindow: kept.window,
    notRead: Math.max(0, kept.window - kept.filings.length),
    saved: true,
  };
}
