/**
 * The read the Updates page draws, with the last good one behind it.
 *
 * The published read lives in the shared store (store.ts). When that store does not answer, the page
 * used to say "No read has been published yet", which is not true, and showed no figures. This keeps
 * the last read this server loaded, with the figures that go with it, in the server's own memory: it
 * is public data, it costs no extra read or write, and it cannot sit in the store that just failed.
 * A server that has loaded none yet asks the database for its copy of the last published read
 * (saved-read.ts, migration 147), and the page says it is the last saved one. With no copy either,
 * the page says the load failed.
 * A server that does hold one asks too, because the one it holds may be days old (it loaded Friday's,
 * the store went away, Monday's was published through another server): the newer of the two is
 * shown. It asks at most once a minute, so a database that is slow as well does not slow every draw.
 * After an outage, the shared store can answer with an older edition. Updates also checks the
 * database when the store is behind the last completed US session. A current answer costs no extra read.
 */
import { sessionView, type SessionView } from '@/lib/updates/session-view';
import { loadLatestReadCopy, type SavedReadLookup } from '@/lib/updates/saved-read';
import { loadFacts, loadLatestRead, type PublishedRead } from '@/lib/updates/store';

interface Figures {
  view: SessionView;
  computedAt: string;
}

export interface LatestRead {
  /** Null when none is published, or when the load failed and none is kept. */
  read: PublishedRead | null;
  figures: Figures | null;
  /** When the store failed or fell behind, the last successful load time if known. */
  failed?: { lastGoodAt: string | null; /** The read shown is the database's copy, not one this server loaded. */ saved?: true };
}

let kept: { read: PublishedRead; figures: Figures | null; at: string } | null = null;

/** How often a server that holds a read asks the database whether its copy is newer. */
export const COPY_ASK_EVERY_MS = 60_000;
let copy: PublishedRead | null = null;
let askedAt: number | null = null;
let pending: Promise<SavedReadLookup> | null = null;

const writtenAt = (read: PublishedRead): number => Date.parse(read.updatedAt ?? read.publishedAt) || 0;

/** A later session, or the same session written again later. Sessions are YYYY-MM-DD, so they sort as text. */
export function isNewerRead(a: PublishedRead, b: PublishedRead): boolean {
  if (a.session !== b.session) return a.session > b.session;
  return writtenAt(a) > writtenAt(b);
}

/** Never combine a writer's words with numbers or a timestamp from a different read. */
async function figuresFor(read: PublishedRead): Promise<Figures | null> {
  try {
    const facts = await loadFacts(read.session);
    return facts && facts.session === read.session && facts.hash === read.factsHash ? { view: sessionView(facts, 'worker'), computedAt: facts.computedAt } : null;
  } catch {
    return null;
  }
}

/** Only public editions are shared. A missing or older answer cannot replace a newer saved one. */
async function checkCopy(now: Date, saved: () => Promise<SavedReadLookup>): Promise<void | 'unreadable'> {
  if (askedAt !== null && now.getTime() - askedAt < COPY_ASK_EVERY_MS && (kept || copy)) return;
  pending ??= saved().catch(() => 'unreadable' as const).finally(() => { pending = null; });
  const found = await pending;
  askedAt = now.getTime();
  if (found === 'unreadable') return found;
  if (found && (!copy || isNewerRead(found, copy))) copy = found;
}

const savedEdition = (read: PublishedRead): LatestRead => ({ read, figures: null, failed: { lastGoodAt: null, saved: true } });

/** All readers share this cache. An older result must not displace a newer one, even across requests. */
function newerLocal(read: PublishedRead | null): LatestRead | null {
  if (copy && (!kept || isNewerRead(copy, kept.read)) && (!read || isNewerRead(copy, read))) return savedEdition(copy);
  if (kept && (!read || isNewerRead(kept.read, read))) {
    return { read: kept.read, figures: kept.figures, failed: { lastGoodAt: kept.at } };
  }
  return null;
}

function lastOrUnavailable(): LatestRead {
  return newerLocal(null) ?? { read: null, figures: null, failed: { lastGoodAt: null } };
}

export async function latestReadForPage(
  now: Date = new Date(),
  saved: () => Promise<SavedReadLookup> = loadLatestReadCopy,
  lastCompleted?: string,
): Promise<LatestRead> {
  let read: PublishedRead | null;
  try {
    read = await loadLatestRead();
  } catch {
    await checkCopy(now, saved);
    return lastOrUnavailable();
  }
  // A publication can succeed only in the database. Even a newly started server must check
  // there before showing an older session or saying there is no published read.
  if (lastCompleted && (!read || read.session < lastCompleted)) {
    const result = await checkCopy(now, saved);
    if (!read && result === 'unreadable') return lastOrUnavailable();
  } else askedAt = null;
  // A caller without a session can get an explicit empty answer, but cannot roll the cache back.
  if (!read && !lastCompleted) return { read: null, figures: null };
  const newer = newerLocal(read);
  if (newer) return newer;
  if (!read) return { read: null, figures: null };
  const figures = await figuresFor(read);
  const arrivedDuringLoad = newerLocal(read);
  if (arrivedDuringLoad) return arrivedDuringLoad;
  if (copy && !isNewerRead(copy, read)) copy = null;
  kept = { read, figures, at: now.toISOString() };
  return { read, figures };
}

/** Test seam: a server that has loaded nothing yet. */
export function forgetLastReadForTests(): void {
  kept = null;
  copy = null;
  askedAt = null;
  pending = null;
}
