/**
 * The filing lists the nightly jobs saved, for the pages and messages that show them. While ENABLE_SAVED_FILING_LISTS is
 * 'true' the app reads these and never asks SEC for a filing list; while it is not, nothing here runs and the app asks SEC
 * as it always has (./filings-live.ts).
 *
 * Two jobs save them, from lists they read anyway (workers/filing_summaries/saved_lists.py), switched by a GitHub variable
 * of the same name: one row a company in small_cap_source_events, `checksum` "sec-scanned-filings:" and the ticker. A third
 * reads them just before the 8:45am message (morning_lists.py beside it). Turn the jobs on first and let them save once,
 * then the app.
 *
 * A row holds SEC's own columns, cut to what the app looks at, so the rules for what a filing says stay in one place. It
 * carries the time SEC was read, so an old list says how old it is. Three answers are kept apart: saved, none saved (left
 * out), and a database that did not answer, which is a throw.
 */
import { z } from 'zod';
import { keptRead } from '@/lib/reads/kept-read';
import { createSupabasePublicClient } from '@/lib/supabase/server';
import type { Submissions } from './client';

export const savedFilingsOn = (): boolean => process.env.ENABLE_SAVED_FILING_LISTS?.trim() === 'true';

const TABLE = 'small_cap_source_events';
const TRY_MS = 3_000;
/** The rows change three times a day at most, and one page view asks for the same company more than once. */
const FRESH_MS = 10 * 60_000;
/** A list no job has read for this long is not shown, as the shared store drops one: "the last 30 days" would no longer be true of it. */
const MAX_AGE_MS = 7 * 86_400_000;

const words = z.array(z.string());
const columns = z.object({ accessionNumber: words, filingDate: words, reportDate: words, acceptanceDateTime: words, form: words, primaryDocument: words, items: words });
/** `not-listed`: SEC's ticker list does not hold the name. `unclear`: its records do not point to one company. */
const heading = z.object({ state: z.enum(['listed', 'not-listed', 'unclear']), readAt: z.string().datetime({ offset: true }), cik: z.number().int().positive().nullish() });
const recentPart = z.object({ recent: columns });
const reportsPart = z.object({ reports: columns, whole: z.boolean() });

export type SavedList =
  | { state: 'listed'; readAt: string; cik: number; /** Every filing of the forms /filings shows, from the last 30 days. */ recent: Submissions }
  | { state: 'not-listed' | 'unclear'; readAt: string };

/** With three years of reports and results too, for the report index (./filing-index.ts). */
export type SavedCompanyList = Extract<SavedList, { state: 'listed' }> & { reports: Submissions } | Extract<SavedList, { state: 'not-listed' | 'unclear' }>;

function listOf(row: unknown): SavedList {
  const { state, readAt, cik } = heading.parse(row);
  if (state !== 'listed') return { state, readAt };
  if (!cik) throw new Error('a saved filing list has no company number');
  return { state, readAt, cik, recent: { cik, filings: { recent: recentPart.parse(row).recent } } };
}

const isFresh = (list: SavedList, nowMs: number): boolean => nowMs - Date.parse(list.readAt) < MAX_AGE_MS;

const key = (symbol: string) => `sec-scanned-filings:${symbol}`;
const lists = keptRead<Record<string, SavedList>>({ freshMs: FRESH_MS, keep: (saved) => Object.keys(saved).length > 0 });
/** "None saved" is not kept: a job may be saving it now. */
const companies = keptRead<SavedCompanyList | null>({ freshMs: FRESH_MS, keep: (saved) => saved !== null });

/** The last 30 days of these companies' filings, by ticker. One with none saved, or none for a week, is left out. */
export async function savedLists(symbols: readonly string[], nowMs = Date.now()): Promise<Record<string, SavedList>> {
  const client = createSupabasePublicClient();
  const wanted = [...new Set(symbols)].sort();
  if (!client || !wanted.length) return {};
  const answer = await lists.ask(async () => {
    const { data, error } = await client
      .from(TABLE)
      // The three years of reports are most of a row, and a list of every company does not show them.
      .select('symbol, state:payload->state, readAt:payload->readAt, cik:payload->cik, recent:payload->recent')
      .in('checksum', wanted.map(key))
      .limit(wanted.length)
      .abortSignal(AbortSignal.timeout(TRY_MS));
    if (error) throw new Error('the saved filing lists were not read');
    // One row that is not what the jobs write must not take every company with it: it is left out, as one not saved.
    return Object.fromEntries((data as unknown as { symbol: string }[]).flatMap((row) => {
      try {
        return [[row.symbol, listOf(row)]];
      } catch {
        return [];
      }
    }));
  }, { now: nowMs, key: wanted.join(',') });
  if (answer.status === 'failed') throw new Error('the saved filing lists were not read');
  return Object.fromEntries(Object.entries(answer.value).filter(([, list]) => isFresh(list, nowMs)));
}

/** One company's saved list with its reports, or null when none is saved for it, or none for a week. */
export async function savedListOf(symbol: string, nowMs = Date.now()): Promise<SavedCompanyList | null> {
  const client = createSupabasePublicClient();
  if (!client) return null;
  const answer = await companies.ask(async () => {
    const { data, error } = await client.from(TABLE).select('payload').eq('checksum', key(symbol)).limit(1).abortSignal(AbortSignal.timeout(TRY_MS));
    if (error) throw new Error('the saved filing list was not read');
    const payload: unknown = data[0]?.payload;
    if (payload === undefined) return null;
    const list = listOf(payload);
    if (list.state !== 'listed') return list;
    const { reports, whole } = reportsPart.parse(payload);
    // An empty `files` is how SEC says that nothing older exists.
    return { ...list, reports: { cik: list.cik, filings: { recent: reports, ...(whole ? { files: [] } : {}) } } };
  }, { now: nowMs, key: symbol });
  if (answer.status === 'failed') throw new Error('the saved filing list was not read');
  return answer.value && isFresh(answer.value, nowMs) ? answer.value : null;
}
