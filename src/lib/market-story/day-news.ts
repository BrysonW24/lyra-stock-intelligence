import { storedArticleKey } from '@/lib/news/stored-article';
import { MESSAGE_NEWS_NAMES, storedNewsWithTags } from '@/lib/news/message-news';
import type { SupabaseLike } from '@/lib/subscribe-store';
import type { NewsRow } from './load';

/** `headline` is what a story's tags are matched by. */
const COLUMNS = 'title, headline, source, source_domain, url, published_at, payload';
const keyOf = (row: NewsRow) => JSON.stringify([row.title, row.source, row.url]);

/**
 * One day of stored headlines for the story, newest first: the newest `limit` of every scanned company's, and with
 * them each one naming a message company that those pushed out. The news worker stores far more in a day than it did
 * when it knew 15 companies, so the limit alone would drop stories the reader used to be shown. Throws when either
 * part could not be read, so the story says the day was not read and never shows part of it as the whole.
 */
export async function newsOfDay(db: SupabaseLike, from: string, to: string, limit: number): Promise<NewsRow[]> {
  const [newest, stored] = await Promise.all([
    db.from('news_items').select(COLUMNS).gte('published_at', from).lt('published_at', to).order('published_at', { ascending: false }).limit(limit),
    storedNewsWithTags<NewsRow>(db, COLUMNS, from, to),
  ]);
  if (newest.error || !newest.data || !stored) throw new Error('stored news read failed');
  const named = [...stored.articles].flatMap(([key, article]) =>
    Date.parse(article.published_at ?? '') < Date.parse(to) &&
    [...stored.tickersByArticle.get(key) ?? []].some(ticker => MESSAGE_NEWS_NAMES.has(ticker)) ? [article] : []);
  const rows = new Map<string, NewsRow>();
  for (const row of [...(newest.data as NewsRow[]), ...named]) {
    const key = storedArticleKey(row);
    const verified = stored.articles.get(key);
    const tickers = verified?.url === row.url ? [...stored.tickersByArticle.get(key) ?? []].sort() : [];
    if (!rows.has(keyOf(row))) rows.set(keyOf(row), { ...row, tickers });
  }
  return [...rows.values()].sort((a, b) => Date.parse(b.published_at ?? '') - Date.parse(a.published_at ?? ''));
}
