/**
 * Made-up counts for "News this week" on the stock page, for the stand-in database: every counted feed read on each
 * of the last 13 weeks' days, with one company named 9 times this week against a usual week of 3. The headlines and
 * their addresses are made up; no real story is shown. The feeds' names are the real ones the count is made from.
 * News that matters has its own stories, for the one reader with a whole made-up scan, so no other picture changes.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FEEDS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/lib/news/counted-feeds.json'), 'utf8')).map((feed) => feed.id);
const DAY = 86_400_000;
/** The stock page the pictures draw. */
export const NEWS_NAME = 'NVDA';
/** This week first, then the 12 weeks before it. */
const WEEKS = [9, 3, 2, 4, 3, 3, 1, 5, 3, 2, 4, 3, 3];
const LISTS = 'c1-sample';

/** The reader whose scan holds 38 made-up companies (`scan` in rows.json). */
const SCAN_READER = '00000000-0000-4000-8000-00000000c4a7';
const CHIPS = ['NVDA', 'AVGO', 'AMD', 'MU', 'TSM', 'ASML', 'ORCL', 'PLTR', 'AAPL', 'MSFT', 'GOOGL', 'META', 'AMZN', 'NFLX', 'TSLA'];
/** Hours old, the made-up headline, and its names: many, one, a list with a name whose move was not stored, and older days. */
const STORIES = [
  [3, 'A made-up headline about an export rule that is long enough to run on to a second line', CHIPS],
  [5, 'Made-up results from one software company', ['CRM']],
  [28, 'Made-up news on four drug makers', ['LLY', 'JNJ', 'UNH', 'ABBV']],
  [30, 'A made-up story on the big banks', ['JPM', 'BAC', 'V']],
  [54, 'Made-up figures on what shoppers spent', ['WMT', 'COST', 'HD', 'MCD', 'AMZN']],
];

function feedRows(now) {
  const at = (hours) => new Date(now - hours * 3_600_000).toISOString();
  const articles = STORIES.map(([hours, headline, tickers], n) => ({
    id: `sample-feed-${n + 1}`, headline, summary: `${headline}.`, source: 'Example Newswire', source_domain: 'example.org', url: `https://example.org/sample-story-${n + 1}`,
    category: 'Macro', sentiment: 'neutral', relevance: 'high', published_at: at(hours), updated_at: at(1), tickers,
  }));
  const counts = { NVDA: 740, AAPL: 512, MSFT: 398, TSLA: 260, AMD: 121 };
  return {
    news_tag_snapshot: [{ only_for: SCAN_READER, articles }],
    hype_scores: Object.entries(counts).map(([ticker, recent_count]) => ({ only_for: SCAN_READER, ticker, recent_count, computed_at: at(1) })),
  };
}

/** The company whose news page the pictures draw (/tickers/AMD/news), with a rise, a fall and a smaller second rise. */
export const PRESS_NAME = 'AMD';
/** Stories a day, seven days back first. The last is the day of the read. */
const PRESS_DAYS = [2, 3, 26, 14, 6, 4, 12, 3];
const OUTLETS = ['Sample Wire', 'Sample Ledger', 'Sample Lantern', 'Sample Harbour News', 'Sample Report', 'Sample Devices Weekly', 'Sample Morning'];

/** Made-up stories about one company, tagged and stored as the news worker keeps them. */
function pressRows(now) {
  const read = now - 2 * 3_600_000;
  const news_items = PRESS_DAYS.flatMap((count, place) => Array.from({ length: count }, (_, n) => {
    const at = new Date(read - (PRESS_DAYS.length - 1 - place) * DAY - n * 60_000).toISOString();
    const source = OUTLETS[(n * 3 + place) % Math.min(OUTLETS.length, 2 + place)];
    const headline = `Sample story ${place + 1}.${n + 1}: a made-up headline about the company`;
    return { id: `sample-press-${place}-${n}`, title: headline, headline, summary: '', source, source_domain: 'example.org', category: 'Macro', sentiment: 'neutral', relevance: 'medium', url: `https://example.org/sample-press-${place}-${n}`, published_at: at, updated_at: at };
  }));
  return {
    news_items,
    ticker_news_map: news_items.map(({ id, headline, source, published_at }) => ({ id: `tag-${id}`, ticker: PRESS_NAME, headline, source, published_at })),
    hype_scores: [{ ticker: PRESS_NAME, hype_score: null, recent_count: news_items.length, positive_pct: null, trend: null, computed_at: new Date(read).toISOString() }],
  };
}

export function newsRows(now) {
  const day = (ago) => new Date(now - ago * DAY).toISOString().slice(0, 10);
  const scout_company_days = WEEKS.flatMap((stories, week) =>
    Array.from({ length: 7 }, (_, place) => day(week * 7 + place)).flatMap((on, place) =>
      ['all', ...FEEDS].map((source_id) => ({ day: on, source_id, lists: LISTS, companies: place === 1 && (source_id === 'all' || source_id === FEEDS[0]) ? { [NEWS_NAME]: stories } : {} })),
    ),
  );
  const stories = Array.from({ length: WEEKS[0] }, (_, n) => ({
    id: `sample-news-${n + 1}`, source_id: FEEDS[0], source_kind: 'rss', url: `https://example.org/sample-advisory-${n + 1}`,
    title: `Sample advisory ${n + 1}: a made-up headline that names the company`, summary: '', published_at: `${day(1)}T0${n}:00:00+00:00`,
    symbols: [], matched_themes: [], unmapped: false, created_at: `${day(1)}T10:00:00+00:00`,
  }));
  const feed = feedRows(now);
  // The scan reader's news is its own, so the other company's stories stay out of it.
  const press = Object.fromEntries(Object.entries(pressRows(now)).map(([table, rows]) => [table, rows.map((row) => ({ ...row, not_for: SCAN_READER }))]));
  return {
    ...press,
    scout_company_days,
    scout_items: stories,
    scout_story_companies: stories.map((story) => ({ story_id: story.id, symbols: [NEWS_NAME], lists: LISTS })),
    scout_story_feeds: [],
    ...feed,
    // Both give counts, each to its own readers.
    hype_scores: [...press.hype_scores, ...feed.hype_scores],
  };
}
