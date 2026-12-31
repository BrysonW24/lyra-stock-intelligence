/**
 * The database's copy of each published market read (migration 147, `published_reads`).
 *
 * The published read lives in the shared store (store.ts). When that store does not answer, a server
 * that has loaded no read yet had nothing to show (25 Dec 2026). The publish route writes each read
 * here as well. The page reads the newest row when the store fails, is empty or falls behind (last-read.ts).
 *
 * The copy never decides a publish and never fails one: a refused write (the table not applied yet,
 * the database away) is logged and the publish carries on. A database that does not answer at all is
 * given a short limit, as the store is, so neither a publish nor a page ever waits on it. A row is the read as everyone sees it,
 * with nothing personal in it. Server only: the table has no policy, so only the service role reads it.
 */
import type { SupabaseLike } from '@/lib/subscribe-store';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { COPY_LIMIT_MS, Saved, within, type Answer } from '@/lib/updates/saved-read-shape';
import type { PublishedRead } from '@/lib/updates/store';

export { COPY_LIMIT_MS };

const TABLE = 'published_reads';

/** The outcome only: never the read's words. */
function note(event: string, error: unknown): void {
  console.warn(JSON.stringify({ at: 'published_reads', event, code: (error as { code?: string } | null)?.code ?? 'error' }));
}

/** Keep a copy of a read that has just been published. True when the row was written. */
export async function saveReadCopy(read: PublishedRead, client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<boolean> {
  if (!client) return false;
  try {
    const row = { session_day: read.session, read, published_at: read.publishedAt, saved_at: new Date().toISOString() };
    const made = (await within(limitMs, client.from(TABLE).upsert(row, { onConflict: 'session_day' }))) as Answer;
    if (made.error) note('copy_not_saved', made.error);
    return !made.error;
  } catch (error) {
    note('copy_not_saved', error);
    return false;
  }
}

/** Only a successful query with an empty list can confirm there is no published copy. */
export type SavedReadLookup = PublishedRead | null | 'unreadable';

export async function loadLatestReadCopy(client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<SavedReadLookup> {
  if (!client) return 'unreadable';
  try {
    const found = (await within(limitMs, client.from(TABLE).select('session_day, read').order('session_day', { ascending: false }).limit(1))) as Answer;
    if (found.error || !Array.isArray(found.data)) {
      note('copy_not_read', found.error);
      return 'unreadable';
    }
    if (found.data.length === 0) return null;
    const [row] = found.data as Array<{ session_day?: unknown; read?: unknown }>;
    const read = Saved.safeParse(row?.read);
    // The row's day and the read's own day must agree: a read is never shown under another day's key.
    if (!read.success || read.data.session !== row?.session_day) {
      note('copy_not_whole', null);
      return 'unreadable';
    }
    return read.data;
  } catch (error) {
    note('copy_not_read', error);
    return 'unreadable';
  }
}

/** Best effort for callers already handling a failed primary read. */
export async function loadSavedRead(client: SupabaseLike | null = createSupabaseServiceClient(), limitMs: number = COPY_LIMIT_MS): Promise<PublishedRead | null> {
  const read = await loadLatestReadCopy(client, limitMs);
  return read === 'unreadable' ? null : read;
}
