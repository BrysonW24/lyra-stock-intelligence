/**
 * One company's own stored stories for its page, and when its news was last read. The shared feed holds only the
 * newest stories across every company, so a quieter name would look as if nothing had been written about it.
 */
import { countedAs } from './read-story-days';
import { indexStoredArticles, storedArticleKey } from './stored-article';
import { reportAddress, reportInstant } from '@/lib/market-story/distinct-reports';
import { distinctStories, storyItem, type NewsRow } from '@/lib/intelligence-live';
import type { IntelligenceItem } from '@/lib/intelligence';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Enough for the card's three, with room for the same headline from several outlets, which the card shows once. */
const TAKEN = 12;

export type CompanyNews =
  /** `readAt`: when Finnhub last answered for this company, null when it never has. That read covers seven days. */
  /** `behind`: a later read took other companies' news and not all of this one's, so stories since `readAt` may be missing. */
  | { status: 'read'; stories: IntelligenceItem[]; readAt: string | null; behind?: true; incomplete?: true }
  | { status: 'unavailable' };

/** One read writes every company's time within moments. A gap longer than this is a read that did not take this company whole. */
const ONE_READ_MS = 10 * 60_000;

/** Null where there is no database to read. */
export async function readCompanyNews(symbol: string): Promise<CompanyNews | null> {
  try {
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const [tags, count, newest] = await Promise.all([
      db.from('ticker_news_map').select('ticker, headline, source, published_at').eq('ticker', symbol).order('published_at', { ascending: false }).order('id').limit(TAKEN),
      // GOOG's stories are counted under GOOGL, so a row of its own is an old one.
      db.from('hype_scores').select('computed_at').eq('ticker', countedAs(symbol)).limit(1),
      db.from('hype_scores').select('computed_at').order('computed_at', { ascending: false }).limit(1),
    ]);
    if (tags.error || count.error) return { status: 'unavailable' };
    const associations = tags.data ?? [];
    if (associations.some(tag => tag.ticker !== symbol || !tag.headline?.trim() || !tag.source?.trim() ||
        !Number.isFinite(reportInstant(tag.published_at)))) return { status: 'unavailable' };
    const wanted = new Set(associations.map(storedArticleKey));
    const readAt = (count.data?.[0]?.computed_at as string | undefined) ?? null;
    if (readAt !== null && !Number.isFinite(reportInstant(readAt))) return { status: 'unavailable' };
    // A failed look at the newest read says nothing: the company's own time still stands.
    const latest = newest.error ? Number.NaN : Date.parse(newest.data?.[0]?.computed_at as string);
    const behind = readAt && latest - Date.parse(readAt) > ONE_READ_MS ? { behind: true as const } : {};
    if (wanted.size === 0) return { status: 'read', stories: [], readAt, ...behind };
    // Asked for by time and matched by headline below: a headline with a quote and a comma in it breaks a request.
    const times = [...new Set(associations.map(tag => tag.published_at))];
    const found = await fetchAllRows<NewsRow>((from, to) =>
      db.from('news_items').select('*').in('published_at', times).order('id').range(from, to));
    if (!found.complete) return { status: 'unavailable' };
    const rows = indexStoredArticles(found.rows);
    const stories = [...wanted].flatMap(key => {
      const row = rows.get(key);
      return row ? storyItem(row, [symbol]) ?? [] : [];
    });
    const incomplete = stories.length !== wanted.size;
    if (incomplete && stories.length === 0) return { status: 'unavailable' };
    return { status: 'read', stories: distinctStories(stories), readAt, ...behind,
      ...(incomplete ? { incomplete: true } : {}) };
  } catch {
    return { status: 'unavailable' };
  }
}

type PageNews = { news: IntelligenceItem[]; newsSource: 'live' | 'sample' | 'unavailable'; newsReadAt?: string | null; newsBehind?: true; newsIncomplete?: true };

/** The shared feed and the company's own stories as one list. A company's failed read is told only when the feed has nothing for it. */
export function withCompanyNews(symbol: string, feed: { feed: IntelligenceItem[]; source: PageNews['newsSource'] } | null, own: CompanyNews | null): PageNews {
  const shared: PageNews = { news: feed?.feed ?? [], newsSource: feed?.source ?? 'unavailable' };
  if (!own) return shared;
  if (own.status === 'unavailable') return shared.news.some((item) => item.tickers.includes(symbol)) ? shared : { news: [], newsSource: 'unavailable' };
  // The two reads may each have just one bulletin, with the same short id but different destinations.
  const address = (item: IntelligenceItem) => JSON.stringify([
    item.sourceName, item.headline, reportAddress(item.sourceUrl)?.href ?? item.sourceUrl ?? item.id,
  ]);
  const held = new Set(own.stories.map(address));
  const news = [...own.stories, ...shared.news.filter((item) => !held.has(address(item)))];
  const collision = new Set(news.map((item) => item.id)).size < news.length;
  return { news: collision ? distinctStories(news) : news, newsSource: 'live', newsReadAt: own.readAt, ...(own.behind ? { newsBehind: own.behind } : {}), ...(own.incomplete ? { newsIncomplete: own.incomplete } : {}) };
}
