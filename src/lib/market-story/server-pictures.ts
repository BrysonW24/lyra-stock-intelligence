import 'server-only';
import type { MarketContextSnapshot } from '@/lib/market-context';
import { bookFor } from '@/lib/updates/book';
import { latestReadForPage } from '@/lib/updates/last-read';
import { tickerWords } from '@/lib/ticker-words';
import { readNameLines, type NameLines } from '@/lib/updates/name-lines';
import { withSavedFigures } from '@/lib/updates/saved-facts';
import type { SessionView } from '@/lib/updates/session-view';
import { loadSoloRead } from '@/lib/updates/solo-read';
import { updatesAvailable } from '@/lib/updates/store';
import { quotesFor, type NameQuote } from '@/lib/updates/your-names';
import { cleanBars } from '@/lib/world/compute';
import { readRecordedCloses } from '@/lib/world/stored';
import type { DashboardData } from '@/types/scanner';
import { lastCompletedSession } from './load';
import { readNewsShare } from './server-news-share';
import { lastThirtyDays, STORY_LINE_DAYS, type StoryPictures, type StorySession, type StoryYield } from './pictures';

/** The 10-year yield as the world board records it. */
export const YIELD_SYMBOL = '^TNX';
/** Calendar days read for the yield's line: its 30 days, and a week so a long weekend never leaves it short. */
const YIELD_WINDOW_DAYS = STORY_LINE_DAYS + 7;
/** The story never waits on the session's figures: past this they are left out, and the read keeps working for the next ask. */
export const SESSION_LIMIT_MS = 2_000;
/** As many of the reader's names as the story tells. */
const NAMES_TOLD = 4;

/** The answer, or null past the limit or on a failure. */
async function soon<T>(work: Promise<T>, limitMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs);
  });
  try {
    return await Promise.race([work.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

const toSession = (day: string, view: SessionView, readAt: string | null): StorySession => ({ day, up: view.up, down: view.down, flat: view.flat, groups: view.groups, readAt });

/**
 * The session Updates draws its pulse and its bars from: the published read's own figures, or Solo's own
 * read. Null when none is published, the store did not answer, or the figures do not belong to the read.
 *
 * The last completed session goes with the ask, as on Updates: the shared store can hold an older read than the
 * database does (it took no writes from 25 to 31 Dec 2026, and the story led with 24 Dec's pulse for a week).
 * An older read that could not be checked against the database is left out: it must not lead another day's story.
 */
export async function storySession(mode: DashboardData['mode'], limitMs: number = SESSION_LIMIT_MS, now: Date = new Date()): Promise<StorySession | null> {
  if (mode === 'solo') {
    const read = await soon(loadSoloRead(), limitMs);
    return read?.view ? toSession(read.session, read.view, read.publishedAt) : null;
  }
  if (!updatesAvailable()) return null;
  const latest = await soon(latestReadForPage(now, undefined, lastCompletedSession(now)).then((found) => withSavedFigures(found)), limitMs);
  if (latest?.failed?.newerUnknown) return null;
  return latest?.read && latest.figures ? toSession(latest.read.session, latest.figures.view, latest.figures.computedAt) : null;
}

/** What the last counted session's news was about, in the time the story waits. Too slow is the same as could not be read. */
async function storyNews(now: Date): Promise<StoryPictures['news'] | null> {
  const found = await soon(readNewsShare(now, (symbol) => tickerWords(symbol).name ?? symbol).then((news) => ({ news })), SESSION_LIMIT_MS);
  return found ? found.news : 'unreadable';
}

/** The yield from the hourly snapshot, with its recorded closes where they could be read. A sample snapshot gives none. */
export async function storyYield(snapshot: MarketContextSnapshot | null, nowMs: number): Promise<StoryYield | null> {
  if (!snapshot || snapshot.source !== 'live' || snapshot.yield10y === null || !Number.isFinite(snapshot.yield10y)) return null;
  const read = await readRecordedCloses([YIELD_SYMBOL], nowMs, undefined, undefined, undefined, YIELD_WINDOW_DAYS).catch(() => null);
  const bars = read?.status === 'ok' ? read.series.get(YIELD_SYMBOL)?.bars : undefined;
  const cleaned = bars ? cleanBars(bars) : null;
  const line = cleaned ? lastThirtyDays(cleaned.days, cleaned.closes) : null;
  return {
    level: snapshot.yield10y,
    changePct: snapshot.yield10yChangePct,
    day: snapshot.days?.yield_10y ?? null,
    readAt: snapshot.capturedAt,
    closes: line?.closes ?? [],
    from: line?.from ?? null,
    to: line?.to ?? null,
  };
}

/**
 * Everything /story draws as a picture. Whose names are priced follows Updates (bookFor): an account's names
 * are its record here, so their prices and 30-day closes are read for it; Solo's names are on the device, so
 * every scanned name's price is sent and no closes; a sample book is nobody's own and gets neither.
 * Each part fails on its own: a part that could not be read is left out, never guessed.
 */
export async function readStoryPictures(data: DashboardData, snapshot: MarketContextSnapshot | null, now: Date): Promise<StoryPictures> {
  const book = bookFor(data);
  const none: Record<string, NameQuote> = {};
  const quotes = book.mode === 'account' ? quotesFor(data, book.symbols) : book.mode === 'device' ? quotesFor(data) : none;
  const told = book.mode === 'account' ? book.symbols.filter((symbol) => quotes[symbol]).slice(0, NAMES_TOLD) : [];
  const [session, yield10y, lines, news] = await Promise.all([
    storySession(data.mode, SESSION_LIMIT_MS, now).catch(() => null),
    storyYield(snapshot, now.getTime()).catch(() => null),
    readNameLines(told).catch((): NameLines => ({})),
    storyNews(now),
  ]);
  return { session, yield10y, quotes, lines, ...(news ? { news } : {}) };
}
