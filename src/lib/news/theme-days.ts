/**
 * Keeps how many stories each theme had, once a New York session (`news_theme_days`, migration 179). Stories go at ten
 * days and a theme's usual share needs twenty sessions, so without this there is never anything to compare with.
 *
 * SERVER ONLY, for the daily job. `theme-share.ts` does the counting, always to the session's close. US companies only:
 * the others are not read against this market's day.
 */
import { hasEndedBy } from '@/lib/ended-listings';
import { closeOn, exchangeOf } from '@/lib/market-calendar';
import { countedAs } from '@/lib/news/read-story-days';
import type { StoryTag } from '@/lib/news/story-days';
import { countSession, likeSessions, sessionClock, themeShares, type SessionCount, type Withheld } from '@/lib/news/theme-share';
import { lastFinishedSession } from '@/lib/price-as-of';
import { APP_VERSION } from '@/lib/version';

/** One saved session, as the table holds it. */
export interface ThemeDayRow extends SessionCount {
  companies: number;
  /**
   * The companies with no whole read since the close, by ticker. The source did not answer for one, or the news job could
   * not store one of its stories as it was sent: `hype_scores` does not say which.
   */
  unread: string[];
}

export type SavedThemeDay =
  | {
      status: 'saved';
      session: string;
      complete: boolean;
      stories: number;
      companies: number;
      unread: string[];
      /** 1 when this run added or replaced the row, 0 when the kept one stands. */
      written: number;
      /** Like sessions kept so far, out of the 20 a change needs, and why no change can be given yet. */
      compared: number;
      withheld: Withheld | null;
    }
  | { status: 'not-applied' | 'no-names' | 'no-session' }
  | { status: 'failed'; reason: string };

type Answer = PromiseLike<{ data: unknown; error: { code?: string } | null }>;
export interface ThemeDayDb {
  /** The companies the news is read for: active and scanned. */
  names: () => Answer;
  /** When each company's news was last read whole. */
  reads: () => Answer;
  /** Every story tag between two instants, or `complete: false` when the list came back cut. */
  tags: (from: string, to: string) => Promise<{ rows: StoryTag[]; complete: boolean }>;
  save: (row: ThemeDayRow, app: string) => Answer;
  kept: (sessions: string[]) => Answer;
}

/**
 * A company counts as read for a session when a whole read of it was stored this long after the close or later. A read of
 * every company takes minutes, so one stored sooner may have asked before the close.
 */
const READ_AFTER_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
/** PostgREST and Postgres for "no such function" and "no such table": the migration has not been applied. */
const NOT_APPLIED = new Set(['PGRST202', '42883', 'PGRST205', '42P01']);

export async function saveThemeDay(db: ThemeDayDb, now: Date): Promise<SavedThemeDay> {
  const failed = (step: string, error: { code?: string }): SavedThemeDay =>
    NOT_APPLIED.has(error.code ?? '') ? { status: 'not-applied' } : { status: 'failed', reason: `${step} ${error.code ?? 'error'}` };

  const session = lastFinishedSession('SPY', now);
  const close = closeOn(session);
  // Null past the end of the market calendar, where a holiday could pass for a session.
  const clock = sessionClock(close);
  if (!clock || clock.session !== session) return { status: 'no-session' };

  const like = likeSessions(session);
  // Asked first: without the table there is nowhere to put a count.
  const before = await db.kept(like);
  if (before.error) return failed('look', before.error);

  const [names, reads] = await Promise.all([db.names(), db.reads()]);
  if (names.error) return failed('names', names.error);
  if (reads.error) return failed('reads', reads.error);
  const followed = ((names.data ?? []) as Array<{ symbol: string }>).map((row) => row.symbol)
    .filter((symbol) => exchangeOf(symbol) === 'US' && !hasEndedBy(symbol, session));
  if (followed.length === 0) return { status: 'no-names' };
  const readAt = new Map(((reads.data ?? []) as Array<{ ticker: string; computed_at: string }>).map((row) => [row.ticker, Date.parse(row.computed_at)]));
  const unread = followed.filter((symbol) => !((readAt.get(countedAs(symbol)) ?? 0) >= close.getTime() + READ_AFTER_MS)).sort();
  // With no company read since the close, the news job has not run. Nothing is saved, so an empty count never stands for the session.
  if (unread.length === followed.length) return { status: 'failed', reason: 'no-news-read' };

  // From a day before the close, which holds the whole of the session's own day; the counting keeps to that day.
  const { rows, complete } = await db.tags(new Date(close.getTime() - DAY_MS).toISOString(), close.toISOString());
  if (!complete) return { status: 'failed', reason: 'stories cut short' };
  const listed = new Set(followed);
  const ours = rows.filter((row) => row.ticker && listed.has(row.ticker));
  const usable = ours.filter((row) => row.headline && row.source && row.published_at);
  const count = countSession(usable.map((row) => ({ ...row, symbols: [row.ticker!] })), clock, unread.length === 0 && usable.length === ours.length);

  const saved = await db.save({ ...count, companies: followed.length, unread }, APP_VERSION);
  if (saved.error) return failed('save', saved.error);
  const back = await db.kept([session]);
  if (back.error) return failed('read back', back.error);
  const kept = ((back.data ?? []) as ThemeDayRow[])[0];
  if (!kept || kept.session !== session) return { status: 'failed', reason: 'read back short' };
  const { compared, withheld } = themeShares(kept, (before.data ?? []) as ThemeDayRow[]);
  return {
    status: 'saved', session, complete: kept.complete, stories: kept.stories, companies: kept.companies, unread: kept.unread,
    written: typeof saved.data === 'number' ? saved.data : 0, compared, withheld,
  };
}
