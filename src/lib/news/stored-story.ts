/**
 * One stored story found by its own address. The news pages read only the newest stories, about a day of them, while a
 * story is kept for ten: without this, one that was saved, shared or left open would stop opening the next day.
 */
import { indexStoredArticles, storedArticleKey } from './stored-article';
import { distinctStories, storyItem, type NewsRow } from '@/lib/intelligence-live';
import type { IntelligenceItem } from '@/lib/intelligence';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** `story` is null when no stored story has this address. */
export type StoredStory = { status: 'read'; story: IntelligenceItem | null } | { status: 'unavailable' };

/** The most words an outlet's name is taken to have: "The Wall Street Journal" has four. */
const OUTLET_WORDS = 6;
/** Rows whose words fit. The address's own hash then says which one it is, so this only has to be enough. */
const TAKEN = 50;
const NONE: StoredStory = { status: 'read', story: null };

/**
 * The words of a live story's address (slugId): the outlet, then the headline. The address does not say where one ends,
 * so each place is asked for. Letters and digits only, so nothing in an address can change what the request asks.
 */
export function storyFilter(id: string): string | null {
  const words = /^live-([a-z0-9-]{1,72})-[a-z0-9]{1,7}$/.exec(id)?.[1].split('-').filter(Boolean) ?? [];
  const like = (part: string[]) => `*${part.join('*')}*`;
  const splits = Array.from({ length: Math.min(OUTLET_WORDS, words.length - 1) }, (_, at) =>
    `and(source.ilike.${like(words.slice(0, at + 1))},headline.ilike.${like(words.slice(at + 1))})`);
  return splits.length ? splits.join(',') : null;
}

/** Null where there is no database to read. */
export async function readStoredStory(id: string): Promise<StoredStory | null> {
  const filter = storyFilter(id);
  if (!filter) return NONE;
  try {
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const found = await db.from('news_items').select('*').or(filter).order('published_at', { ascending: false }).limit(TAKEN);
    if (found.error) return { status: 'unavailable' };
    const row = [...indexStoredArticles((found.data ?? []) as NewsRow[]).values()].filter((one) => storyItem(one, [])?.id === id);
    // Two stories under one headline share this address. Neither is guessed at.
    if (row.length !== 1) return NONE;
    const tags = await db.from('ticker_news_map').select('ticker, headline, source, published_at')
      .eq('headline', row[0].headline).eq('source', row[0].source).order('ticker').limit(1000);
    if (tags.error) return { status: 'unavailable' };
    const key = storedArticleKey(row[0]);
    const tickers = [...new Set((tags.data ?? []).filter((tag) => storedArticleKey(tag) === key).flatMap((tag) => tag.ticker ? [tag.ticker as string] : []))];
    // The feed leaves out a story on no company Lyra scans, and so does this.
    const item = tickers.length ? storyItem(row[0], tickers) : null;
    return { status: 'read', story: item ? distinctStories([item])[0] : null };
  } catch {
    return { status: 'unavailable' };
  }
}
