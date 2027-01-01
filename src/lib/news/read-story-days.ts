/**
 * The stored stories behind "In the news" for one company: every story of the last days read, and the links of the
 * ones the page lists. `company-news.ts` reads six for the stock page's card; this page counts them all.
 */
import { reportInstant } from '@/lib/market-story/distinct-reports';
import { cache } from 'react';
import type { IntelligenceItem } from '@/lib/intelligence';
import { storyItem, type NewsRow } from '@/lib/intelligence-live';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { indexStoredArticles, storedArticleKey } from './stored-article';
import { DAYS_BACK, type StoryTag } from './story-days';

/** A second share class of a company is counted under the first: SAME_COMPANY in workers/intelligence_worker/company_names.py. */
const COUNTED_UNDER: Record<string, string> = { GOOG: 'GOOGL' };
export const countedAs = (symbol: string) => COUNTED_UNDER[symbol] ?? symbol;
/** Story times asked about at once, so no one address grows too long. */
const TIMES_ASKED = 60;
const DAY_MS = 86_400_000;

export type StoryRead =
  /** Every story from the days the last read covers. `readAt` is when Finnhub last answered. */
  | { status: 'read'; tags: StoryTag[]; readAt: string }
  /** Finnhub has never answered for this company, so there is nothing to count. */
  | { status: 'never' }
  | { status: 'unavailable' };

/** Null where there is no database to read. A list that came back cut is a failed read: half a count is a wrong one. */
export const readStoryTags = cache(async (symbol: string): Promise<StoryRead | null> => {
  try {
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const count = await db.from('hype_scores').select('computed_at').eq('ticker', countedAs(symbol)).limit(1);
    if (count.error) return { status: 'unavailable' };
    const readAt = count.data?.[0]?.computed_at as string | undefined;
    if (!readAt) return { status: 'never' };
    if (!Number.isFinite(reportInstant(readAt))) return { status: 'unavailable' };
    // A day early, so the first day is whole in New York; the counting keeps to the days read.
    const since = new Date(Date.parse(readAt) - (DAYS_BACK + 2) * DAY_MS).toISOString();
    const { rows, complete } = await fetchAllRows<StoryTag>((from, to) =>
      db.from('ticker_news_map').select('ticker, headline, source, published_at').eq('ticker', symbol).gte('published_at', since)
        .order('published_at', { ascending: false }).order('headline').order('source').range(from, to));
    if (!complete || rows.some(row => row.ticker !== symbol || !row.headline?.trim() || !row.source?.trim() ||
        !Number.isFinite(reportInstant(row.published_at)))) return { status: 'unavailable' };
    return { status: 'read', tags: rows, readAt };
  } catch {
    return { status: 'unavailable' };
  }
});

/**
 * The stored story behind each tag, in the same order, for its link. A tag whose story is no longer stored keeps its
 * place with none, so the list never holds fewer than its count. Null when the read failed.
 */
export async function readStories(symbol: string, tags: readonly StoryTag[]): Promise<Array<{ tag: StoryTag; story: IntelligenceItem | null }> | null> {
  if (tags.some(tag => tag.ticker && tag.ticker !== symbol)) return null;
  if (tags.length === 0) return [];
  try {
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const times = [...new Set(tags.map((tag) => tag.published_at))];
    const asked = Array.from({ length: Math.ceil(times.length / TIMES_ASKED) }, (_, i) => times.slice(i * TIMES_ASKED, (i + 1) * TIMES_ASKED));
    // Asked for by time and matched by headline here: a headline with a quote and a comma in it breaks a request.
    const answers = await Promise.all(asked.map((some) => fetchAllRows<NewsRow>((from, to) => db.from('news_items').select('*').in('published_at', some).order('id').range(from, to))));
    if (answers.some((answer) => !answer.complete)) return null;
    const found = indexStoredArticles(answers.flatMap((answer) => answer.rows));
    return tags.map((tag) => {
      const row = found.get(storedArticleKey(tag));
      return { tag, story: row ? storyItem(row, [symbol]) : null };
    });
  } catch {
    return null;
  }
}
