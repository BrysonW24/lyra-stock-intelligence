/**
 * One stored story found by its own address. The news pages read only the newest stories, about a day of them, while a
 * story is kept for ten: without this, one that was saved, shared or left open would stop opening the next day.
 */
import { indexStoredArticles, storedArticleKey } from './stored-article';
import { slugId, storyItem, type NewsRow } from '@/lib/intelligence-live';
import type { IntelligenceItem } from '@/lib/intelligence';
import { correctedAddress, creditedArticleAddress, reportAddress } from '@/lib/market-story/distinct-reports';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** `story` is null when no stored story has this address. */
export type StoredStory = { status: 'read'; story: IntelligenceItem | null } | { status: 'unavailable' };

/** The most words an outlet's name is taken to have: "The Wall Street Journal" has four. */
const OUTLET_WORDS = 6;
/** Rows whose words fit. The address's own hash then says which one it is, so this only has to be enough. */
const TAKEN = 50;
type DevelopmentTag = Pick<NewsRow, 'headline' | 'source' | 'published_at'> & { ticker?: string | null };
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
    const row = [...indexStoredArticles((found.data ?? []) as NewsRow[]).values()].filter((one) =>
      storyItem(one, [])?.id === id || (one.headline && one.source && slugId(one.headline, one.source) === id));
    // Two stories under one headline share this address. Neither is guessed at.
    if (row.length !== 1) return NONE;
    const tags = await db.from('ticker_news_map').select('ticker, headline, source, published_at')
      .eq('headline', row[0].headline).eq('source', row[0].source).order('ticker').limit(1000);
    if (tags.error) return { status: 'unavailable' };
    const key = storedArticleKey(row[0]);
    const tickers = [...new Set((tags.data ?? []).filter((tag) => storedArticleKey(tag) === key).flatMap((tag) => tag.ticker ? [tag.ticker as string] : []))];
    // The feed leaves out a story on no company Lyra scans, and so does this.
    const item = tickers.length ? storyItem(row[0], tickers) : null;
    return { status: 'read', story: item ? { ...item, id } : null };
  } catch {
    return { status: 'unavailable' };
  }
}

/** Read explicitly linked reports that may have aged out of the feed. A partial read cannot establish that an edit is absent. */
export async function readStoredDevelopment(item: IntelligenceItem): Promise<IntelligenceItem[] | null> {
  const own = reportAddress(item.sourceUrl);
  if (!own || own.username || own.password || item.tickers.length === 0) return [];
  const original = creditedArticleAddress(item.originalUrl);
  const parent = correctedAddress(own, item.headline, item.tickers);
  const addresses = new Set([own.href, new URL(item.sourceUrl!).href]);
  if (original) {
    addresses.add(original.href);
    addresses.add(new URL(item.originalUrl!).href);
  }
  if (parent) addresses.add(parent.href);
  const articleAddress = creditedArticleAddress(parent?.href ?? own.href);
  if (articleAddress && !articleAddress.search) {
    addresses.add(articleAddress.href + '/correction');
    for (const field of ['correction', 'corrected']) {
      for (const value of ['1', 'true']) addresses.add(`${articleAddress.href}?${field}=${value}`);
    }
  }
  try {
    const db = await createSupabaseServerClient();
    if (!db) return null;
    const variants = [...addresses];
    const [byLink, byCredit] = await Promise.all([
      db.from('news_items').select('*').in('url', variants).order('id').limit(TAKEN),
      db.from('news_items').select('*').in('payload->>original_url', variants).order('id').limit(TAKEN),
    ]);
    if (byLink.error || byCredit.error || !byLink.data || !byCredit.data ||
        byLink.data.length >= TAKEN || byCredit.data.length >= TAKEN) return null;
    const rows = indexStoredArticles([...byLink.data, ...byCredit.data] as NewsRow[]);
    const times = [...new Set([...rows.values()].flatMap(row => row.published_at ? [row.published_at] : []))];
    if (!times.length) return [];
    const tags = await fetchAllRows<DevelopmentTag>((from, to) =>
      db.from('ticker_news_map').select('ticker, headline, source, published_at')
        .in('published_at', times).order('id').range(from, to), { maxPages: 3 });
    if (!tags.complete) return null;
    const companies = new Map<string, Set<string>>();
    for (const tag of tags.rows) {
      if (!tag.ticker) continue;
      const key = storedArticleKey(tag);
      if (!rows.has(key)) continue;
      const set = companies.get(key) ?? new Set<string>();
      set.add(tag.ticker);
      companies.set(key, set);
    }
    const scope = [...item.tickers].sort().join(',');
    return [...rows].flatMap(([key, row]) => {
      const tickers = [...companies.get(key) ?? []].sort();
      if (tickers.join(',') !== scope) return [];
      const entry = storyItem(row, tickers);
      return entry && entry.id !== item.id ? [entry] : [];
    });
  } catch {
    return null;
  }
}
