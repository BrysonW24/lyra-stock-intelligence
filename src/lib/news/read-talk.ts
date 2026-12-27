/**
 * What Home and Portfolio read of the stories counted by day (`company_story_days`), on the server with the service role:
 * the table has no policy, and what leaves here is numbers. Empty until the nightly count is switched on.
 */
import { cache } from 'react';
import { cached } from '@/lib/cache';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/lib/supabase/server';
import { readDayCounts } from './read-usual-days';
import { LOUD_FROM, newYorkDay, type StoryTag } from './story-days';
import { daysBefore } from './talk';
import { talkedAbout, type TalkedName } from './talk-days';
import { USUAL_FROM_DAY, USUAL_OVER_DAYS, usualBefore } from './usual-days';

/** The last day that is over in New York. */
export const yesterdayInNewYork = (now: Date) => daysBefore(newYorkDay(now.toISOString())!, 1);

/** The last day of the picture: the last one counted, or yesterday where the count has fallen behind, so its gap shows. */
export function lastDrawn(counted: string, now: Date): string {
  const yesterday = yesterdayInNewYork(now);
  return counted < daysBefore(yesterday, 1) ? yesterday : counted;
}

/** How many days back to ask for, to have `days` before yesterday in New York: the reader counts from today's date in UTC. */
export const daysAsked = (days: number) => days + 2;

/** The names talked about more than usual on the last day counted, and how many names were counted that day. */
export interface TalkedToday {
  day: string;
  counted: number;
  names: TalkedName[];
}

/** Home is drawn once this has answered, so nothing moves later. A slow answer is given up, and the next Home has it. */
export const TALK_WAIT_MS = 800;
const KEPT_FOR_SECONDS = 1800;
/** A count older than this many days is not Home's news. */
const STALE_AFTER_DAYS = 2;

/**
 * One small read of the last day finds the names with enough stories to be unusual, and only theirs are read back 90 days.
 * Null when nothing is counted, when the count is days old, and until a usual can show: with none, "each is near its own
 * usual" would not be true.
 */
async function findTalked(now: Date): Promise<TalkedToday | null> {
  const db = createSupabaseServiceClient();
  if (!db) return null;
  const end = (ascending: boolean) => db.from('company_story_days').select('day').order('day', { ascending }).limit(1);
  const [first, last] = await Promise.all([end(true), end(false)]);
  const day = last.data?.[0]?.day as string | undefined;
  const began = first.data?.[0]?.day as string | undefined;
  if (!day || !began || day < daysBefore(yesterdayInNewYork(now), STALE_AFTER_DAYS) || began > daysBefore(day, USUAL_FROM_DAY - 1)) return null;
  const today = await db.from('company_story_days').select('symbol, stories').eq('day', day).limit(1000);
  if (today.error || !today.data?.length) return null;
  const names = today.data.map((row) => ({ symbol: String(row.symbol), stories: Number(row.stories) }));
  const loud = names.filter(({ stories }) => stories >= LOUD_FROM);
  // On a day with no such name one is still read, to know there is a usual to be near.
  const read = await readDayCounts((loud.length > 0 ? loud : names.slice(0, 1)).map(({ symbol }) => symbol), daysAsked(USUAL_OVER_DAYS + STALE_AFTER_DAYS), now);
  if (read.status !== 'read' || ![...read.counts.values()].some((saved) => usualBefore(day, saved) !== null)) return null;
  return { day, counted: names.length, names: talkedAbout(read.counts, day) };
}

/** Home's list, the same for every reader, so it is worked out once and kept for half an hour. Never throws. */
export const readTalkedToday = cache(async (now: Date = new Date(), waitMs = TALK_WAIT_MS): Promise<TalkedToday | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
  const found = cached('news:talked-today:v1', KEPT_FOR_SECONDS, async () => {
    const answer = await findTalked(now);
    // Only an answer is kept. A failed read is asked again next time.
    if (!answer) throw new Error('nothing counted');
    return answer;
  }).catch(() => null);
  const answer = await Promise.race([found, late]);
  clearTimeout(timer);
  return answer;
});

/** Each name's newest stored story of one New York day, for a row about it. A name with none, or a failed read, is left out. */
export async function readTopStories(symbols: readonly string[], day: string): Promise<Map<string, StoryTag>> {
  const top = new Map<string, StoryTag>();
  if (symbols.length === 0) return top;
  try {
    const db = await createSupabaseServerClient();
    if (!db) return top;
    // New York's day starts at 4am or 5am UTC, so this is a little wider, and each story's own day is checked.
    const { rows } = await fetchAllRows<StoryTag & { ticker: string }>((first, last) =>
      db.from('ticker_news_map').select('ticker, headline, source, published_at').in('ticker', [...symbols]).gte('published_at', `${day}T00:00:00Z`).lt('published_at', `${daysBefore(day, -2)}T00:00:00Z`)
        .order('published_at', { ascending: false }).order('ticker').order('headline').range(first, last));
    for (const row of rows) if (!top.has(row.ticker) && row.headline && row.source && newYorkDay(row.published_at) === day) top.set(row.ticker, row);
    return top;
  } catch {
    return top;
  }
}
