/**
 * Made-up counts for how much a company is talked about (news-coverage-v3.html), for the stand-in database: 15 months of
 * stories a day for a few names, two of them far above their usual on the last day. Every count, headline and outlet is made
 * up. NVDA and MSFT are left uncounted, so a stock page with no count is still pictured as it is today, and so are the
 * names of news-rows.mjs, whose own pictures are drawn from what is counted for them there.
 */

import { PRESS_READER } from './news-rows.mjs';

/** The company whose All coverage the pictures draw. */
export const TALK_NAME = 'AVGO';
const DAYS_BACK = 455;
/** Days before the last counted one that were far above usual, and how many stories each had. */
const LOUD = { 0: 14, 33: 21, 60: 11, 150: 18, 288: 25 };
/** Days never read: a gap in the picture, never a quiet day. */
const UNREAD = [42, 43, 44];
/** The others in its theme, two more of the charts reader's holdings, and about how many stories each has a day. */
const OTHERS = { TSM: 6, ASML: 4, ANET: 2, VRT: 2, ETN: 1, GEV: 1, CEG: 1, JPM: 5, COST: 1 };
/** The second name far above its usual on the last day. */
const ALSO_LOUD = { TSM: 26 };
const OUTLETS = ['Sample Wire', 'Sample Lantern', 'Sample Ledger', 'Sample Harbour News', 'Sample Report', 'Sample Morning', 'Sample Weekly'];
const DAY = 86_400_000;

const newYork = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const dayOf = (at) => newYork.format(new Date(at));
const before = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) - by * DAY).toISOString().slice(0, 10);

/** An ordinary day: a little either side of `base`, and fewer at a weekend. */
function ordinary(day, base) {
  const number = Date.parse(`${day}T00:00:00Z`) / DAY;
  const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
  return Math.max(0, weekend ? base - 2 : base + [0, 1, -1, 0, 1][number % 5]);
}

export function talkRows(now) {
  const last = before(dayOf(now), 1);
  const days = Array.from({ length: DAYS_BACK }, (_, ago) => ({ ago, day: before(last, ago) }));
  // The other page's reader reads every saved count, so these are kept out of that one reader's sight. The app reads them by name, as the server.
  const row = (symbol, day, stories) => ({ not_for: PRESS_READER, symbol, day, stories, outlets: Math.min(stories, OUTLETS.length), rule: 1 });

  const own = days.filter(({ ago }) => !UNREAD.includes(ago)).map(({ ago, day }) => row(TALK_NAME, day, LOUD[ago] ?? ordinary(day, 3)));
  const others = Object.entries(OTHERS).flatMap(([symbol, base]) => days.map(({ ago, day }) => row(symbol, day, (ago === 0 && ALSO_LOUD[symbol]) || ordinary(day, base))));

  // The headlines still kept: the last eight days, each day with as many as it counts.
  const news_items = own.slice(0, 8).flatMap(({ day, stories }, ago) => Array.from({ length: stories }, (_, n) => {
    const at = `${day}T${String(19 - Math.floor(n / 4)).padStart(2, '0')}:${String(50 - (n % 4) * 12).padStart(2, '0')}:00.000Z`;
    const source = OUTLETS[(n * n + ago) % OUTLETS.length];
    const headline = `Sample report ${ago + 1}.${n + 1}: a made-up headline about the company`;
    return { id: `sample-talk-${ago}-${n}`, title: headline, headline, summary: '', source, source_domain: 'example.org', category: 'Macro', sentiment: 'neutral', relevance: 'medium', url: `https://example.org/sample-talk-${ago}-${n}`, published_at: at, updated_at: at };
  }));
  return {
    company_story_days: [...own, ...others],
    news_items,
    ticker_news_map: news_items.map(({ id, headline, source, published_at }) => ({ id: `tag-${id}`, ticker: TALK_NAME, headline, source, published_at })),
    hype_scores: [{ ticker: TALK_NAME, hype_score: null, recent_count: news_items.length, positive_pct: null, trend: null, computed_at: new Date(now - 2 * 3_600_000).toISOString() }],
  };
}
