/**
 * The stored news the Telegram reads choose from: stories that name one of the 15 companies in
 * contracts/message-news-names.json, and no others. The news worker tags every scanned company, and reads the same
 * file, so the app can show more news without the messages changing. Adding a name there changes what messages say.
 */
import { indexStoredArticles, storedArticleKey } from './stored-article';
import messageNames from '../../../contracts/message-news-names.json';
import { fetchAllRows } from '@/lib/supabase/paging';
import type { SupabaseLike } from '@/lib/subscribe-store';

export const MESSAGE_NEWS_NAMES: ReadonlySet<string> = new Set(Object.keys(messageNames));

type Story = { headline?: string | null; title?: string | null; source?: string | null; published_at?: string | null };
type Tag = Story & { ticker?: string | null };

/** Complete article and tag reads, joined by the stored title, distributor and publication time. */
export async function storedNewsWithTags<T extends Story>(db: SupabaseLike, columns: string, since: string, until?: string) {
  const page = (table: string, wanted: string) => (from: number, to: number) => {
    const query = db.from(table).select(wanted).gte('published_at', since);
    return (until ? query.lte('published_at', until) : query).order('published_at', { ascending: false }).order('id').range(from, to);
  };
  const [stories, tags] = await Promise.all([
    fetchAllRows<T>(page('news_items', columns)),
    fetchAllRows<Tag>(page('ticker_news_map', 'ticker, headline, source, published_at')),
  ]);
  if (!stories.complete || !tags.complete) return null;
  const articles = indexStoredArticles(stories.rows);
  const tickersByArticle = new Map<string, Set<string>>();
  for (const tag of tags.rows) {
    const key = storedArticleKey(tag);
    if (!tag.ticker || !articles.has(key)) continue;
    const tickers = tickersByArticle.get(key) ?? new Set<string>();
    tickers.add(tag.ticker);
    tickersByArticle.set(key, tickers);
  }
  return { articles, tickersByArticle };
}

/** Stored news for the message watchlist. A story without an unambiguous tag stays out. */
export async function storedForMessages<T extends Story>(db: SupabaseLike, columns: string, since: string, until?: string): Promise<T[] | null> {
  const found = await storedNewsWithTags<T>(db, columns, since, until);
  if (!found) return null;
  return [...found.articles].flatMap(([key, article]) =>
    [...found.tickersByArticle.get(key) ?? []].some(ticker => MESSAGE_NEWS_NAMES.has(ticker)) ? [article] : []);
}
