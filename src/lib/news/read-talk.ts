/**
 * Reads the stories counted by day for each company (`company_story_days`), on the server with the service role: the
 * table has no policy, and what leaves here is numbers. Empty until the nightly count is switched on.
 */
import { cache } from 'react';
import { cached } from '@/lib/cache';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isMissingTable } from '@/lib/subscribe-store';
import { MARK_STORIES } from './words';
import { COUNTED_UNDER } from './read-story-days';
import { newYorkDay, type StoryTag } from './story-days';
import { daysBefore, READ_FOR_USUAL, TALK_SPANS, talkedAbout, USUAL_OVER, type CountedDay, type TalkedName } from './talk';

type Row = { symbol: string; day: string; stories: number; rule: number };

/** The last day that is over in New York. */
export const yesterdayInNewYork = (now: Date) => daysBefore(newYorkDay(now.toISOString())!, 1);

/** The last day of the picture: the last one counted, or yesterday where the count has fallen behind, so its gap shows. */
export function lastDrawn(counted: string, now: Date): string {
  const yesterday = yesterdayInNewYork(now);
  return counted < daysBefore(yesterday, 1) ? yesterday : counted;
}

/** The name a company's stories are counted under: a second share class is counted with the first. */
export const countedUnder = (symbol: string) => COUNTED_UNDER[symbol.toUpperCase()] ?? symbol.toUpperCase();

/**
 * Every day counted from `from` on, for each name that has one. "none" is a copy with no database or without the table,
 * where nothing is counted; "unread" is a read that failed. Days counted by an older rule than a name's newest are left
 * out: two rules find different stories, so their counts are never set against each other.
 */
export async function readStoryCounts(symbols: readonly string[], from: string): Promise<Map<string, CountedDay[]> | 'none' | 'unread'> {
  const db = createSupabaseAdminClient();
  if (!db) return 'none';
  if (symbols.length === 0) return new Map();
  try {
    let missing = false;
    const { rows, complete } = await fetchAllRows<Row>(async (first, last) => {
      const answer = await db.from('company_story_days').select('symbol, day, stories, rule').in('symbol', [...new Set(symbols.map(countedUnder))]).gte('day', from).order('symbol').order('day').range(first, last);
      if (isMissingTable(answer.error)) missing = true;
      return answer;
    });
    if (missing) return 'none';
    if (!complete) return 'unread';
    const kept = new Map<string, Row[]>();
    for (const row of rows) kept.set(row.symbol, [...(kept.get(row.symbol) ?? []), row]);
    const counts = new Map<string, CountedDay[]>();
    for (const symbol of new Set(symbols.map((each) => each.toUpperCase()))) {
      const own = kept.get(countedUnder(symbol));
      if (own) counts.set(symbol, own.filter((row) => row.rule === own.at(-1)!.rule).map(({ day, stories }) => ({ day, stories })));
    }
    return counts;
  } catch {
    return 'unread';
  }
}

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
 * Null when nothing is counted, when the count is days old, and until there are 30 days to take a usual from: with no
 * usual, "each is near its own usual" would not be true.
 */
async function findTalked(now: Date): Promise<TalkedToday | null> {
  const db = createSupabaseAdminClient();
  if (!db) return null;
  const end = (ascending: boolean) => db.from('company_story_days').select('day').order('day', { ascending }).limit(1);
  const [first, last] = await Promise.all([end(true), end(false)]);
  const day = last.data?.[0]?.day as string | undefined;
  const began = first.data?.[0]?.day as string | undefined;
  if (!day || !began || day < daysBefore(yesterdayInNewYork(now), STALE_AFTER_DAYS) || began > daysBefore(day, READ_FOR_USUAL)) return null;
  const today = await db.from('company_story_days').select('symbol, stories').eq('day', day).limit(1000);
  if (today.error || !today.data?.length) return null;
  const loud = today.data.filter((row) => Number(row.stories) >= MARK_STORIES).map((row) => String(row.symbol));
  const counts = await readStoryCounts(loud, daysBefore(day, USUAL_OVER + TALK_SPANS['1M']));
  if (typeof counts === 'string') return null;
  return { day, counted: today.data.length, names: talkedAbout(counts, day) };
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
