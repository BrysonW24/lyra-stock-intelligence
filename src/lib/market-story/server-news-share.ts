import 'server-only';
import { z } from 'zod';
import { US_MARKET_HALF_DAYS } from '@/lib/market-calendar';
import { likeSessions, themeLabel, themeShares, UNCLASSIFIED, type SessionCount } from '@/lib/news/theme-share';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { lastCompletedSession, previousUsClose } from './load';
import type { NewsShare } from './news-share';

/** PostgREST and Postgres for "no such table": migration 179 has not been applied here. */
const NOT_APPLIED = new Set(['PGRST205', '42P01']);
const COLUMNS = 'session, minutes, complete, stories, themes, unread';

const Count = z.object({
  session: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  minutes: z.number(),
  complete: z.boolean(),
  stories: z.number().int().nonnegative(),
  themes: z.record(z.string(), z.object({
    weight: z.number(),
    stories: z.number().int().nonnegative(),
    mostlyOne: z.object({ symbol: z.string(), stories: z.number().int() }).nullable(),
  })),
  unread: z.array(z.string()),
});
type KeptDay = SessionCount & { unread: string[] };

type Answer = PromiseLike<{ data: unknown; error: { code?: string } | null }>;
export interface NewsShareDb {
  /** The days kept among these sessions. */
  kept: (sessions: string[]) => Answer;
}

function database(): NewsShareDb | null {
  const client = createSupabaseServiceClient();
  return client ? { kept: (sessions) => client.from('news_theme_days').select(COLUMNS).in('session', sessions) } : null;
}

/** A saved day and the days before it, as the card draws them. `nameOf` gives a company's name for its ticker. */
export function newsShareOf(today: KeptDay, earlier: readonly SessionCount[], nameOf: (symbol: string) => string): NewsShare {
  const { shares, compared } = themeShares(today, earlier);
  return {
    day: today.session,
    ...(US_MARKET_HALF_DAYS.has(today.session) ? { early: true as const } : {}),
    stories: today.stories,
    compared,
    ...(today.complete ? {} : { part: { unread: today.unread.map(nameOf) } }),
    rows: shares.map(({ theme, share, usual, stories, mostlyOne }) => ({
      theme,
      label: themeLabel(theme),
      share: Math.round(share),
      usual: usual === null ? null : Math.round(usual),
      stories,
      mostlyOne: mostlyOne && stories > 1 ? { name: nameOf(mostlyOne.symbol), stories: mostlyOne.stories } : null,
      ...(theme === UNCLASSIFIED ? { unclassified: true as const } : {}),
    })),
  };
}

/**
 * What the last counted session's news was about. The count is made some hours after the close, so until then the session
 * before is given, under its own day. Null when neither is kept or there is no database: nothing was counted, which is not
 * "no stories". 'unreadable' when the database could not say.
 */
export async function readNewsShare(now: Date, nameOf: (symbol: string) => string, db: NewsShareDb | null = database()): Promise<NewsShare | null | 'unreadable'> {
  if (!db) return null;
  const last = lastCompletedSession(now);
  const before = sessionBefore(last);
  try {
    const found = await db.kept([...new Set([last, before, ...likeSessions(last), ...likeSessions(before)])]);
    if (found.error) return NOT_APPLIED.has(found.error.code ?? '') ? null : 'unreadable';
    if (!Array.isArray(found.data)) return 'unreadable';
    // A damaged day is not used. It then counts as one not kept, never as a day with no stories.
    const days = new Map(found.data.flatMap((row) => {
      const day = Count.safeParse(row);
      return day.success ? [[day.data.session, day.data as KeptDay] as const] : [];
    }));
    const today = days.get(last) ?? days.get(before);
    return today ? newsShareOf(today, [...days.values()], nameOf) : null;
  } catch {
    return 'unreadable';
  }
}

/** The session before this one, whatever its length. */
function sessionBefore(session: string): string {
  return previousUsClose(new Date(`${session}T22:00:00Z`)).slice(0, 10);
}
