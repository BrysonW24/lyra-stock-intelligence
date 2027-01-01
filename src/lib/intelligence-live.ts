/**
 * Server-side intelligence reads the published news tag snapshot and hype scores.
 * The legacy news and map tables supply the feed before the first snapshot. Both paths use live providers
 * only. Same contract as calendar-live.ts and kept out of intelligence.ts so that module
 * stays importable from client components.
 *
 * Fallback contract: the bundled demo feed is for a build with NO database. With one
 * configured it never stands in - a failed read is 'unavailable', and empty tables are a
 * live feed with nothing in it. Never a throw to the page.
 */
import { indexStoredArticles, storedArticleKey } from '@/lib/news/stored-article';
import { openingOutlet, publisherUnknown } from '@/lib/news/outlet-name';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { reportAddress, reportOrder } from '@/lib/market-story/distinct-reports';
import {
  demoIntelligenceFeed,
  demoTickerHypeMap,
  type HypeImpact,
  type IntelligenceCategory,
  type IntelligenceItem,
  type Relevance,
  type Sentiment,
  type TickerHype,
} from '@/lib/intelligence';

export type IntelligenceSource = 'live' | 'sample' | 'unavailable';

export interface IntelligenceDataset {
  feed: IntelligenceItem[];
  hypeMap: Record<string, TickerHype>;
  /** When each company was last counted, the ones with no story included. Absent when that is not known for all of them. */
  countedAt?: Record<string, string>;
  /** 'live' = rows from the nightly sync; 'unavailable' = that read failed; 'sample' = no database. */
  source: IntelligenceSource;
  updatedAt: string | null;
  /** How many stories the read stops at, when it reached that many: older ones are stored and not in `feed`. */
  newestOnly?: number;
}

const SAMPLE: () => IntelligenceDataset = () => ({
  feed: demoIntelligenceFeed,
  hypeMap: demoTickerHypeMap,
  source: 'sample',
  updatedAt: null,
});

const noRows = (source: 'live' | 'unavailable'): IntelligenceDataset => ({ feed: [], hypeMap: {}, source, updatedAt: null });

const CATEGORIES: ReadonlySet<string> = new Set<IntelligenceCategory>([
  'Earnings', 'Product launch', 'AI announcement', 'Analyst upgrade', 'Analyst downgrade',
  'Partnership', 'Regulatory', 'Macro', 'Litigation', 'Guidance', 'M&A',
]);
const SENTIMENTS: ReadonlySet<string> = new Set<Sentiment>(['positive', 'mixed', 'neutral', 'negative', 'unknown']);
const RELEVANCES: ReadonlySet<string> = new Set<Relevance>(['high', 'medium', 'low']);
const HYPE_TRENDS: ReadonlySet<string> = new Set<HypeImpact>(['rising', 'steady', 'cooling']);

// Exported for direct behavioral coverage of the DB-row -> IntelligenceItem mapping (audit V9:
// the live-read module carrying the fabrication fix had no tests). Each validator defaults an
// unknown/absent value to a safe member rather than trusting raw DB text.
export function asCategory(raw: unknown): IntelligenceCategory {
  return typeof raw === 'string' && CATEGORIES.has(raw) ? (raw as IntelligenceCategory) : 'Unclassified';
}
export function asSentiment(raw: unknown): Sentiment {
  return typeof raw === 'string' && SENTIMENTS.has(raw) ? (raw as Sentiment) : 'unknown';
}
export function asRelevance(raw: unknown): Relevance {
  return typeof raw === 'string' && RELEVANCES.has(raw) ? (raw as Relevance) : 'medium';
}
export function asTrend(raw: unknown): HypeImpact {
  return typeof raw === 'string' && HYPE_TRENDS.has(raw) ? (raw as HypeImpact) : 'steady';
}

/** Derive a source type from the stored category (the worker does not store one). */
export function sourceTypeFor(category: IntelligenceCategory): IntelligenceItem['sourceType'] {
  switch (category) {
    case 'Earnings':
    case 'Guidance':
      return 'earnings';
    case 'Analyst upgrade':
    case 'Analyst downgrade':
      return 'analyst';
    case 'Product launch':
    case 'AI announcement':
      return 'press_release';
    case 'Regulatory':
    case 'Litigation':
    case 'M&A':
      return 'sec_filing';
    case 'Macro':
      return 'macro';
    default:
      return 'news';
  }
}

export interface NewsRow {
  payload?: { event_at?: string; publisher_updated_at?: string; original_url?: string; edited?: { seen_at?: string; published_at?: string } } | null;
  headline?: string | null;
  summary?: string | null;
  source?: string | null;
  source_domain?: string | null;
  url?: string | null;
  category?: string | null;
  published_at?: string | null;
  sentiment?: string | null;
  relevance?: string | null;
  updated_at?: string | null;
}

type SnapshotArticle = NewsRow & { id: string; tickers: string[] };

interface TickerMapRow {
  published_at?: string | null;
  ticker?: string | null;
  headline?: string | null;
  source?: string | null;
}

interface HypeRow {
  ticker?: string | null;
  recent_count?: number | string | null;
  computed_at?: string | null;
}

/** FNV-1a over the text, 32 bits written in base 36 (seven characters at most): the same on every run and machine. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * A live story's id, which is also its address: the source and headline as words, cut short, then a short hash
 * of the whole source and headline, so two stories from one source that open with the same words never share
 * an id (and the second row never opens the first story). Same story, same id.
 */
export function slugId(headline: string, source: string, identity?: string): string {
  const words = `${source}-${headline}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72);
  const key = identity ? JSON.stringify([source, headline, identity]) : `${source}\n${headline}`;
  return `live-${[words, hashOf(key)].filter(Boolean).join('-')}`;
}

/** How long a stored summary was when the news worker cut it at a fixed length, mid-word, with no mark. */
const OLD_CUT = 200;

/**
 * A summary the news worker cut mid-word, shown up to its last whole word with an ellipsis. The worker
 * now ends a long summary itself (`clip_summary`), so this is only for rows it stored before: exactly 200
 * characters and no sentence end. Anything else is shown as stored.
 */
export function endCutSummary(summary: string): string {
  if (Array.from(summary).length !== OLD_CUT || /[.!?\u2026]["')\]\u201d\u2019]*$/.test(summary)) return summary;
  const whole = summary.replace(/\s+\S*$/, '').replace(/[\s,;:\-\u2013\u2014]+$/, '');
  return `${whole || summary}\u2026`;
}

/** A stored story as the screens take it; null for a row with no headline, source or time. */
export function storyItem(row: NewsRow, tickers: string[]): IntelligenceItem | null {
  if (!row.headline || !row.source || !row.published_at) return null;
  const category = asCategory(row.category);
  const opensAt = openingOutlet(row.source, row.source_domain, row.url);
  return {
    // The same headline can point at different articles across company history and the feed.
    id: slugId(row.headline, row.source, reportAddress(row.url)?.href ?? row.url ?? row.published_at),
    tickers,
    sourceType: sourceTypeFor(category),
    sourceName: row.source,
    ...(opensAt ? { opensAt } : {}),
    ...(publisherUnknown(row.source, row.source_domain, row.url) ? { publisherUnknown: true } : {}),
    ...(row.url ? { sourceUrl: row.url } : {}),
    ...(typeof row.payload?.event_at === 'string' ? { eventAt: row.payload.event_at } : {}),
    ...(typeof row.payload?.original_url === 'string' ? { originalUrl: row.payload.original_url } : {}),
    ...(typeof row.payload?.publisher_updated_at === 'string' ? { publisherUpdatedAt: row.payload.publisher_updated_at } : {}),
    ...(typeof row.payload?.edited?.seen_at === 'string' ? { editSeenAt: row.payload.edited.seen_at } : {}),
    ...(typeof row.payload?.edited?.published_at === 'string' ? { revisedPublication: row.payload.edited.published_at } : {}),
    ...(row.updated_at ? { sourceReadAt: row.updated_at } : {}),
    sourceDomain: row.source_domain || `${row.source.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com`,
    category,
    headline: row.headline,
    summary: row.summary ? endCutSummary(row.summary) : row.headline,
    publishedAt: row.published_at,
    sentiment: asSentiment(row.sentiment),
    relevance: asRelevance(row.relevance),
    // No live trend exists (the worker no longer writes one), so every live row is 'steady' and nothing shows it.
    hypeImpact: 'steady',
    // No confidence field: live rows carry no per-item scoring yet - the old
    // hardcoded 'medium' rendered as a per-item measurement (2026-08-14 audit).
  };
}

/** The newest stories the feed reads. Every scanned company's stories are stored, so this is about a day of them. */
const FEED_STORIES = 240;
/** The most counts asked for at once: one row for each company, so a few hundred today. */
const COUNTS_READ = 1000;
/** Story times asked about at once, so no one address grows too long. */
const TIMES_ASKED = 60;

/** Preserve existing story addresses unless two reports would open the same detail page. */
export function distinctStories(items: IntelligenceItem[]): IntelligenceItem[] {
  const groups = new Map<string, Map<string, IntelligenceItem>>();
  for (const item of items) {
    const group = groups.get(item.id) ?? new Map<string, IntelligenceItem>();
    const identity = JSON.stringify([reportAddress(item.sourceUrl)?.href ?? item.sourceUrl, item.tickers]);
    const previous = group.get(identity);
    if (!previous || reportOrder(item.publishedAt) > reportOrder(previous.publishedAt)) group.set(identity, item);
    groups.set(item.id, group);
  }
  return [...groups.values()].flatMap((group) => [...group].map(([identity, item]) =>
    group.size === 1 ? item : { ...item, id: slugId(item.headline, item.sourceName, identity) },
  )).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/** All intelligence for the feed. Rows with no ticker mapping are dropped (the feed is ticker-tagged). */
export async function getIntelligenceLive(): Promise<IntelligenceDataset> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return SAMPLE();

  try {
    const [snapshot, hype] = await Promise.all([
      supabase.from('news_tag_snapshot').select('articles').maybeSingle(),
      supabase.from('hype_scores').select('ticker, recent_count, computed_at').order('recent_count', { ascending: false }).limit(COUNTS_READ),
    ]);
    const articles = snapshot.data?.articles as SnapshotArticle[] | undefined;
    const tickersByKey = new Map<string, Set<string>>();
    let newsRows: (NewsRow | SnapshotArticle)[];
    let full = false;
    if (Array.isArray(articles)) {
      newsRows = articles;
    } else {
      // An absent table or row is expected during rollout. Other failures must stay visible.
      if (snapshot.error && !['42P01', 'PGRST205'].includes(snapshot.error.code)) return noRows('unavailable');
      const news = await supabase.from('news_items').select('*').order('published_at', { ascending: false }).order('id').limit(FEED_STORIES);
      if (news.error) return noRows('unavailable');
      full = (news.data ?? []).length >= FEED_STORIES;
      const stored = indexStoredArticles((news.data ?? []) as NewsRow[]);
      newsRows = [...stored.values()];
      // Avoid one long URL and page every matching association in a stable order. Asked for by time and matched by
      // headline below: one headline with a quote and a comma in it would break the request, and lose the whole feed.
      const times = [...new Set(newsRows.flatMap((row) => row.published_at ? [row.published_at] : []))];
      for (let offset = 0; offset < times.length; offset += TIMES_ASKED) {
        const { rows, complete } = await fetchAllRows<TickerMapRow>((from, to) =>
          supabase.from('ticker_news_map').select('ticker, headline, source, published_at')
            .in('published_at', times.slice(offset, offset + TIMES_ASKED)).order('id').range(from, to),
        );
        if (!complete) return noRows('unavailable');
        for (const row of rows) {
          if (!row.ticker || !row.headline || !row.source) continue;
          const key = storedArticleKey(row);
          if (!stored.has(key)) continue;
          const tickers = tickersByKey.get(key) ?? new Set<string>();
          tickers.add(row.ticker);
          tickersByKey.set(key, tickers);
        }
      }
    }
    if (!newsRows.length) return noRows('live');

    const hypeMap: Record<string, TickerHype> = {};
    const counts = hype.error ? [] : (hype.data ?? []) as HypeRow[];
    // A full read may have stopped short of the companies with no story, so it cannot say who was never counted.
    const countedAt = counts.length > 0 && counts.length < COUNTS_READ
      ? Object.fromEntries(counts.flatMap((row) => row.ticker && row.computed_at ? [[row.ticker, row.computed_at]] : []))
      : undefined;
    if (!hype.error) {
      for (const row of counts) {
        // A company read and found with none is told on its own page, with the days read. Here it is not a count to rank.
        if (!row.ticker || !Number(row.recent_count)) continue;
        hypeMap[row.ticker] = {
          ticker: row.ticker,
          recentCount: Math.round(Number(row.recent_count ?? 0)),
          computedAt: row.computed_at ?? null,
        };
      }
    }

    const tagged: IntelligenceItem[] = [];
    for (const row of newsRows) {
      if (!row.headline || !row.source || !row.published_at) continue;
      // Published tags belong to this article. Legacy tags also need an exact publication time.
      const tags = 'tickers' in row ? new Set(row.tickers) : tickersByKey.get(storedArticleKey(row));
      if (!tags?.size) continue;
      const tickers = [...tags].sort();
      const item = storyItem(row, tickers);
      if (item) tagged.push(item);
    }
    const feed = distinctStories(tagged);
    if (feed.length === 0) return noRows('live');

    // When the news was read. The talk counts are worked out on their own and carry their own time, so a fresh count
    // never makes old news look freshly read.
    const updatedAt = newsRows.map((r) => r.updated_at ?? '').filter(Boolean).sort().at(-1) ?? null;

    // Never mix provenance inside one dataset: an empty/errored hype read used to
    // substitute the DEMO hype map while source stayed 'live', so fabricated buzz
    // scores (NVDA 92 rising...) rendered under the green Live banner as "from the
    // nightly news sync" (2026-08-14 audit). Empty is the truth; the feed renders an
    // honest not-synced state for the hype meter instead.
    return {
      feed,
      hypeMap,
      ...(countedAt ? { countedAt } : {}),
      source: 'live',
      updatedAt,
      ...(full ? { newestOnly: FEED_STORIES } : {}),
    };
  } catch {
    return noRows('unavailable');
  }
}
