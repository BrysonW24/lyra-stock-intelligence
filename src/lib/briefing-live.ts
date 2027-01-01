/**
 * Server-side read of the AI briefing: the `stock_scanner_runs` rows the briefing worker writes
 * (job_name `ai_briefing`, workers/stock_scanner/ai_briefing.py), one per evening, with the
 * checked items on the row's payload. The mapping itself is in briefing.ts (client-safe); this
 * file only does the read.
 *
 * Fallback contract: unconfigured, empty, or any error degrades to `source: 'none'` and an empty list,
 * never a sample dressed as tonight's research. When either source did not answer, `failed` says so: with
 * nothing found the page says it did not load, and with an edition found it says a newer one may be missing.
 *
 * With the updates store away, the free briefing's evenings published meanwhile come from the database
 * (updates/saved-briefing.ts). `failed` still says the store was silent: it can hold others. The public Solo site has
 * no database, so there they come from main (briefing-public.ts), and `failed` is what main says of its own read.
 */
import { briefingFromRow, type Briefing, type BriefingRunRow } from '@/lib/briefing';
import { readEditionsFromMain, type PublishedEdition, type PublishedEditions } from '@/lib/briefing-public';
import { lastBriefingEvening } from '@/lib/briefing-schedule';
import { onSoloHost } from '@/lib/solo-host';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadBriefingCopies } from '@/lib/updates/saved-briefing';
import { loadRecentBriefings, updatesAvailable, type StoredBriefing } from '@/lib/updates/store';

export interface BriefingDataset {
  briefings: Briefing[];
  /** 'live' = rows from the worker; 'none' = nothing stored yet (or unreachable). */
  source: 'live' | 'none';
  /** A source did not answer, so what was found may not be all there is, or the newest. */
  failed?: boolean;
}

/**
 * Both briefings Lyra publishes, newest first and one per date: the paid briefing's rows from the
 * database when it is configured, and the free briefing from the updates store (Redis - the one
 * that needs no database). A date with both keeps the paid one (it researched the web).
 */
export async function getBriefings(limit = 7): Promise<BriefingDataset> {
  // Either source failing leaves the other, and is said: the one that answered can hold only old editions.
  const [paidRead, freeRead] = await Promise.allSettled([paidBriefingsOrThrow(limit), freeBriefings(limit)]);
  const paid = paidRead.status === 'fulfilled' ? paidRead.value : [];
  const { found: free, silent } = freeRead.status === 'fulfilled' ? freeRead.value : NOTHING_HEARD;
  const seen = new Set(paid.map((briefing) => briefing.date));
  const briefings = [...paid, ...free.filter((briefing) => !seen.has(briefing.date))].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, limit);
  const failed = paidRead.status === 'rejected' || silent;
  return { briefings, source: briefings.length > 0 ? 'live' : 'none', failed };
}

/** The free briefing's evenings, and whether the store that holds them was silent. */
interface FreeRead {
  found: Briefing[];
  silent: boolean;
}

const NOTHING_HEARD: FreeRead = { found: [], silent: true };

/** The briefing in an edition, or null for one that is damaged, misdated or from the future. */
function asBriefing({ stored, saved }: PublishedEdition): Briefing | null {
  if (stored?.kind !== 'briefing') return null;
  const now = Date.now();
  const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  const briefing = briefingFromRow({ payload: stored.payload, finished_at: stored.publishedAt });
  if (!briefing || briefing.date !== stored.date || briefing.date > today || !(Date.parse(stored.publishedAt) <= now)) return null;
  return saved ? { ...briefing, savedCopy: true as const } : briefing;
}

const whole = (stored: StoredBriefing[], saved: boolean): PublishedEdition[] =>
  stored.map((entry) => ({ stored: entry, saved })).filter((edition) => asBriefing(edition) !== null);

/** Is the evening that should be out by now among these? */
const isCurrent = (latest: string | undefined): boolean => latest !== undefined && latest >= lastBriefingEvening(new Date());

/** The editions this site holds itself: the shared store's, and the database's copies of any newer evening.
 * A recovering store can answer before the writer has copied the missed nights back.
 * Only check for newer published copies when the expected evening is absent.
 * A current shared edition wins, and this reader never writes to either store. */
export async function publishedEditions(limit: number): Promise<PublishedEditions> {
  if (!updatesAvailable()) return { editions: [], silent: false };
  let editions: PublishedEdition[] = [];
  let silent = false;
  try {
    const entries = await loadRecentBriefings(limit);
    editions = whole(entries, false);
    silent = editions.length !== entries.length;
  } catch {
    silent = true;
  }
  const latest = editions[0]?.stored.date;
  if (isCurrent(latest)) return { editions, silent };
  const saved = await loadBriefingCopies(limit, latest ?? null).catch(() => 'unreadable' as const);
  if (saved === 'unreadable') return { editions, silent };
  const copies = whole(saved, true);
  const newer = copies.filter((copy) => !latest || copy.stored.date > latest);
  return { editions: [...newer, ...editions].slice(0, limit), silent: silent || copies.length !== saved.length };
}

/** The free briefing's evenings. On Solo, with the newest one missing here, main's stand in: main answers for both. */
async function freeBriefings(limit: number): Promise<FreeRead> {
  let { editions, silent } = await publishedEditions(limit);
  const latest = editions[0]?.stored.date;
  if (updatesAvailable() && !isCurrent(latest) && (await onSoloHost())) {
    const main = await readEditionsFromMain();
    if (main) {
      const readable = main.editions.filter((edition) => asBriefing(edition) !== null);
      const newer = readable.filter((edition) => !latest || edition.stored.date > latest);
      editions = [...newer, ...editions].slice(0, limit);
      silent = main.silent || readable.length !== main.editions.length;
    }
  }
  return { found: editions.flatMap((edition) => asBriefing(edition) ?? []), silent };
}

/** The paid briefing's rows; no database is none, and a read that fails throws. */
async function paidBriefingsOrThrow(limit: number): Promise<Briefing[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('stock_scanner_runs')
    .select('started_at, finished_at, payload')
    .eq('job_name', 'ai_briefing')
    .eq('status', 'success')
    .order('started_at', { ascending: false })
    // A "no briefing tonight" run is a success row with no items; over-fetch so `limit` is briefings.
    .limit(limit * 3);
  if (error) throw new Error(error.message);
  if (!data) return [];
  const seen = new Set<string>();
  const briefings: Briefing[] = [];
  for (const row of data as BriefingRunRow[]) {
    const briefing = briefingFromRow(row);
    if (!briefing || seen.has(briefing.date)) continue;
    seen.add(briefing.date);
    briefings.push(briefing);
    if (briefings.length >= limit) break;
  }
  return briefings;
}

/** The newest briefing either source holds, or why there is none to show. */
export type LatestBriefing = { status: 'stored'; briefing: Briefing } | { status: 'empty' } | { status: 'failed' };

/**
 * The newest briefing, for a card that only shows what is stored (Home's Evening briefing). Unlike
 * getBriefings it keeps "nothing stored" apart from "could not look": a source that did not answer,
 * with nothing found in the other, is 'failed', never 'empty'. A date with both keeps the paid one.
 */
export async function readLatestBriefing(): Promise<LatestBriefing> {
  const [paid, freeRead] = await Promise.allSettled([paidBriefingsOrThrow(1), freeBriefings(1)]);
  const free = freeRead.status === 'fulfilled' ? freeRead.value : NOTHING_HEARD;
  const found = [...(paid.status === 'fulfilled' ? paid.value : []), ...free.found];
  // Stable sort: on the same date the paid briefing, listed first, stays first.
  const newest = found.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  if (newest) return { status: 'stored', briefing: newest };
  return paid.status === 'rejected' || free.silent ? { status: 'failed' } : { status: 'empty' };
}
