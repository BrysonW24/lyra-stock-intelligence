/**
 * Made-up counts for "News this week" on the stock page, for the stand-in database: every counted feed read on each
 * of the last 13 weeks' days, with one company named 9 times this week against a usual week of 3. The headlines and
 * their addresses are made up; no real story is shown. The feeds' names are the real ones the count is made from.
 * News that matters has its own stories, for the one reader with a whole made-up scan, who also holds the company in the
 * news: NVDA, AAPL, MSFT and TSLA are counted for that reader alone.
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
  // AMD is counted from its own stories (`pressRows`), so the reader of both pages has one count for it.
  const counts = { NVDA: 740, AAPL: 512, MSFT: 398, TSLA: 260 };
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

/** The reader who holds a company with a year of saved counts, and the only one shown these companies. */
export const PRESS_READER = '00000000-0000-4000-8000-00000000be55';
/** A company with a usual day of 3 and a rise on the chart, one with an ordinary month, and the others of their group. */
export const USUAL_NAME = 'SWKS';
export const CALM_NAME = 'ENTG';
const CALM_DAYS = [3, 2, 4, 3, 1, 2, 3, 1];
/** symbol, company, price, its stories on a usual trading day. */
const GROUP = [['SWKS', 'Skyworks Solutions', 72, 3], ['ENTG', 'Entegris', 96, 3], ['TER', 'Teradyne', 188, 5], ['MPWR', 'Monolithic Power Systems', 940, 4], ['LSCC', 'Lattice Semiconductor', 71, 2], ['ONTO', 'Onto Innovation', 152, 1]];

/** Made-up stories about one company, tagged and stored as the news worker keeps them. `apart` keeps two companies' stories off the same second. */
function pressRows(now, { name = PRESS_NAME, days = PRESS_DAYS, key = 'press', apart = 0, only_for } = {}) {
  const mine = only_for ? { only_for } : {};
  const read = now - 2 * 3_600_000;
  const news_items = days.flatMap((count, place) => Array.from({ length: count }, (_, n) => {
    const at = new Date(read - (days.length - 1 - place) * DAY - n * 60_000 - apart * 1000).toISOString();
    const source = OUTLETS[(n * 3 + place) % Math.min(OUTLETS.length, 2 + place)];
    const headline = `Sample story ${place + 1}.${n + 1}: a made-up headline about the company`;
    return { ...mine, id: `sample-${key}-${place}-${n}`, title: headline, headline, summary: '', source, source_domain: 'example.org', category: 'Macro', sentiment: 'neutral', relevance: 'medium', url: `https://example.org/sample-${key}-${place}-${n}`, published_at: at, updated_at: at };
  }));
  return {
    news_items,
    ticker_news_map: news_items.map(({ id, headline, source, published_at }) => ({ ...mine, id: `tag-${id}`, ticker: name, headline, source, published_at })),
    hype_scores: [{ ...mine, ticker: name, hype_score: null, recent_count: news_items.length, positive_pct: null, trend: null, computed_at: new Date(read).toISOString() }],
  };
}

/** The saved daily counts of a group (company_story_days) up to yesterday in New York, and the reader who holds one of its names. */
function usualRows(now) {
  const newYork = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const today = Date.parse(`${newYork.format(new Date(now - 2 * 3_600_000))}T12:00:00Z`);
  const quiet = (at) => [0, 6].includes(new Date(at).getUTCDay());
  // How long ago a rise was, in days, and its stories that day. Three days each, so one is always a trading day.
  const rises = { 13: 31, 14: 18, 15: 12, 140: 14, 141: 22, 142: 19, 230: 16, 231: 28, 232: 11 };
  const company_story_days = GROUP.flatMap(([symbol, , , usual]) => Array.from({ length: symbol === USUAL_NAME || symbol === CALM_NAME ? 460 : 110 }, (_, n) => {
    const at = today - (n + 1) * DAY;
    const loud = symbol === USUAL_NAME ? rises[n + 1] : undefined;
    const stories = quiet(at) ? 0 : loud ?? (usual > 1 ? usual - 1 + (n % 3) : usual);
    return { symbol, day: new Date(at).toISOString().slice(0, 10), stories, outlets: Math.min(stories, 4), rule: 1 };
  }));
  const at = new Date(now - 3_600_000).toISOString();
  const stock_tickers = GROUP.map(([symbol, company, price]) => ({
    only_for: PRESS_READER, symbol, company_name: company, name: company, category: 'semiconductor', is_active: true, scan_enabled: true, exchange: 'NASDAQ', currency: 'USD', newest: [{ close: price }], older: [],
    stock_signals: [{
      symbol, timeframe: '1h', candle_time: at, signal_score: 60, signal_type: 'Hourly scan', signal_status: 'watchlist', previous_signal_score: 58, signal_score_delta: 2, action_state: 'watch', lifecycle_state: 'unchanged', explanation: null,
      raw_payload: { close: price, price_change_1d: 0.4, rsi_14: 50, previous_rsi_14: 49, rsi_delta: 1, macd_histogram: 0.1, previous_macd_histogram: 0.05, macd_histogram_slope: 0.05, macd_state: 'Bullish', volume_ratio: 1 },
    }],
  }));
  const portfolio_positions = [['NVDA', 20, 120], [USUAL_NAME, 4, 80]].map(([symbol, quantity, average_buy_price], n) => ({
    id: `70000000-0000-4000-8000-0000be55000${n + 1}`, user_id: PRESS_READER, symbol, quantity, average_buy_price, brokerage_fee: 3, purchase_date: '2026-02-03', target_allocation_pct: null, stop_loss_price: null, take_profit_price: null,
    notes: null, is_active: true, is_enriched: true, needs_snapshot: false, created_at: '2026-02-03T00:00:00Z', updated_at: '2026-02-03T00:00:00Z',
  }));
  return { company_story_days, stock_tickers, portfolio_positions, profiles: [{ id: PRESS_READER, display_name: 'Sample Reader', created_at: '2026-01-05T00:00:00Z' }] };
}

/** Several sets of rows as one, a table at a time. */
const together = (...sets) => sets.reduce((all, set) => {
  for (const [table, rows] of Object.entries(set)) all[table] = [...(all[table] ?? []), ...rows];
  return all;
}, {});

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
  return {
    ...together(
      pressRows(now),
      pressRows(now, { name: USUAL_NAME, key: 'usual', apart: 20, only_for: PRESS_READER }),
      pressRows(now, { name: CALM_NAME, days: CALM_DAYS, key: 'calm', apart: 40, only_for: PRESS_READER }),
      usualRows(now),
      // Both give counts, and never two for one company a reader is shown.
      feedRows(now),
    ),
    scout_company_days,
    scout_items: stories,
    scout_story_companies: stories.map((story) => ({ story_id: story.id, symbols: [NEWS_NAME], lists: LISTS })),
    scout_story_feeds: [],
  };
}
