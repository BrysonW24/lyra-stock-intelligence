/**
 * The evening briefing in the database (migration 156, `published_briefings`), for a night the shared
 * store does not answer.
 *
 * The briefing lives in the shared store (store.ts). While that store did not answer, the writer could
 * not ask what was published, nothing could be published, and the pages had none to show (25 Dec 2026).
 * So, only then:
 *   - the writer's question is answered from here (api/updates/briefing)
 *   - the briefing is published here (api/updates/publish)
 *   - the pages read the evenings held here (briefing-live.ts)
 * A night the store answers writes nothing here. Once it answers again, `putBack` gives it the evenings
 * it missed, so they stay on the page and their stories count in the repeat check.
 *
 * A row is the briefing as everyone sees it, with nothing personal in it. Server only: the table has no
 * policy, so only the service role reads it. Every call has a short limit, so no page waits on it.
 */
import { z } from 'zod';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { COPY_LIMIT_MS, DAY_RE, within, type Answer } from '@/lib/updates/saved-read-shape';
import { listBriefingDates, saveBriefing, type StoredBriefing } from '@/lib/updates/store';

const TABLE = 'published_briefings';

/** How far back an evening is still put back. Inside the 90 dates the store lists, so it is never put back twice. */
export const PUT_BACK_DAYS = 31;

/** The outcome only: never a row's contents. */
function note(event: string, error: unknown): void {
  console.warn(JSON.stringify({ at: TABLE, event, code: (error as { code?: string } | null)?.code ?? 'error' }));
}

/** A row is only used whole: a damaged one is no briefing. Its items are checked again where they are drawn (briefing.ts). */
const Stored = z.object({
  kind: z.literal('briefing'),
  date: z.string().regex(DAY_RE),
  publishedAt: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});

/** The briefings in an answer, in its order. A damaged row, or one filed under another date, is left out and noted. */
function wholeRows(rows: Array<{ briefing_date?: unknown; briefing?: unknown }>): StoredBriefing[] {
  return rows.flatMap((row) => {
    const briefing = Stored.safeParse(row.briefing);
    if (briefing.success && briefing.data.date === row.briefing_date) return [briefing.data];
    note('briefing_not_whole', null);
    return [];
  });
}

/** Keep a briefing the store could not take. True when the row was written. */
export async function saveBriefingCopy(briefing: StoredBriefing, client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<boolean> {
  if (!client) return false;
  try {
    const row = { briefing_date: briefing.date, briefing, published_at: briefing.publishedAt, saved_at: new Date().toISOString() };
    const made = (await within(limitMs, client.from(TABLE).upsert(row, { onConflict: 'briefing_date' }))) as Answer;
    if (made.error) note('briefing_not_saved', made.error);
    return !made.error;
  } catch (error) {
    note('briefing_not_saved', error);
    return false;
  }
}

/** The whole briefings one question finds, or 'unreadable' when the database could not say (not applied, away): never "none held". */
async function ask(question: (client: SupabaseLike) => PromiseLike<unknown>, client: SupabaseLike | null, limitMs: number): Promise<StoredBriefing[] | 'unreadable'> {
  if (!client) return 'unreadable';
  try {
    const found = (await within(limitMs, question(client))) as Answer;
    // An answer with no list in it (an empty reply from a gateway) says nothing about the rows: only an empty list is none.
    if (!found.error && Array.isArray(found.data)) return wholeRows(found.data);
    note('briefings_not_read', found.error);
  } catch (error) {
    note('briefings_not_read', error);
  }
  return 'unreadable';
}

/** The newest `limit` briefings held here, newest first; with `since`, none from before that date. */
export function loadBriefingCopies(limit: number, since: string | null = null, client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<StoredBriefing[] | 'unreadable'> {
  return ask(
    (db) => {
      const rows = db.from(TABLE).select('briefing_date, briefing');
      return (since ? rows.gte('briefing_date', since) : rows).order('briefing_date', { ascending: false }).limit(limit);
    },
    client,
    limitMs,
  );
}

/** One date's briefing, or null when none is held for it. */
export async function loadBriefingCopy(date: string, client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<StoredBriefing | null | 'unreadable'> {
  const found = await ask((db) => db.from(TABLE).select('briefing_date, briefing').eq('briefing_date', date).limit(1), client, limitMs);
  return found === 'unreadable' ? found : (found[0] ?? null);
}

/**
 * With the store answering: give it the evenings published while it was away, and return the dates it
 * then lists. A date it already lists is left alone. A database that cannot say changes nothing.
 */
export async function putBack(
  dates: string[],
  nowMs: number = Date.now(),
  held: (limit: number, since: string) => Promise<StoredBriefing[] | 'unreadable'> = loadBriefingCopies,
): Promise<string[]> {
  const since = new Date(nowMs - PUT_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const saved = await held(PUT_BACK_DAYS + 1, since);
  const missed = saved === 'unreadable' ? [] : saved.filter((briefing) => !dates.includes(briefing.date));
  if (missed.length === 0) return dates;
  for (const briefing of missed) await saveBriefing(briefing);
  return listBriefingDates();
}
