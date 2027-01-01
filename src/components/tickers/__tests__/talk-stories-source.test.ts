import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { it, vi } from 'vitest';
import { talkStories } from '../talk-stories';
import { buildLiveWire } from '@/lib/feed';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.client }));
const row = (id: string, minute: number, url: string, headline = 'Issuer notice', source = 'Desk') => ({
  id, headline, source, url, published_at: new Date(Date.UTC(2026, 11, 29, 16, minute)).toISOString(),
});
const tag = ({ headline, source, published_at }: ReturnType<typeof row>, ticker = 'SYN') =>
  ({ ticker, headline, source, published_at });

it('opens each dated bulletin at its own source and leaves an ambiguous or stale tag unlinked', async () => {
  const a = row('a', 1, 'https://desk.invalid/news?id=71&utm_campaign=keep#section');
  const b = row('b', 2, 'https://desk.invalid/news?id=72');
  const correction = row('c', 3, 'https://desk.invalid/news?id=72&correction=1', 'Correction: issuer notice');
  const tags = [tag(b), tag(a), tag(correction)];
  for (const articles of [[a, b, correction], [correction, b, a]]) {
    held.client = fakeSupabase({ news_items: articles });
    const links = await talkStories('SYN', tags);
    deepStrictEqual(links.map((s) => s.href), [b.url, a.url, correction.url]);
  }
  const clash = { ...b, id: 'd', published_at: a.published_at };
  held.client = fakeSupabase({ news_items: [a, clash, { ...a, id: 'e' }, correction] });
  deepStrictEqual((await talkStories('SYN', tags)).map((s) => s.href), [null, null, correction.url]);
  // Another requested time brings B into the same result as a missing A.
  const anchor = { ...correction, published_at: b.published_at };
  held.client = fakeSupabase({ news_items: [b, anchor] });
  deepStrictEqual((await talkStories('SYN', [tag(a), tag(anchor)])).map((s) => s.href), [null, anchor.url]);
});

it('keeps the primary Wire link and ticker when a syndicated address is oversized', async () => {
  const title = 'Synthetic issuer opens a new processing plant this week';
  const primary = row('primary', 2, 'https://desk.invalid/articles/91?utm_source=keep', title);
  const second = row('other', 1, 'https://other.invalid/articles/' + 'x'.repeat(9000), title, 'Other');
  const wire = async (articles: (typeof primary)[]) => {
    const db = fakeSupabase({ news_items: articles, ticker_news_map: articles.map((s) => tag(s)) });
    const lookups: string[] = [];
    held.client = { from: (table: string) => {
      const query = db.from(table);
      const original = query.in.bind(query);
      query.in = (name: string, values: unknown[]) => {
        lookups.push(name);
        deepStrictEqual(values, articles.map((s) => s.published_at));
        return original(name, values);
      };
      return query;
    } };
    const { feed } = await getIntelligenceLive();
    deepStrictEqual(lookups, ['published_at']);
    return buildLiveWire([], feed, [], false, false, false, false, '2026-12-29');
  };
  const baseline = await wire([primary]);
  const joined = await wire([primary, second]);
  strictEqual(joined.length, 1);
  strictEqual(joined[0]!.url, primary.url);
  strictEqual(joined[0]!.ticker, 'SYN');
  const { headlineLinks, ...lead } = joined[0]!;
  deepStrictEqual(lead, baseline[0]);
  deepStrictEqual(headlineLinks?.map((link) => link.url), [second.url]);
});

it('shows the verified publisher in company coverage without replacing the supplied link', async () => {
  const first = { ...row('resolved', 1, 'https://finnhub.io/api/news?id=123', 'Issuer notice', 'Yahoo'), source_domain: 'www.tikr.com' };
  const second = { ...row('unknown', 2, 'https://finnhub.io/api/news?id=124', 'Another issuer notice', 'Yahoo'), source_domain: 'finnhub.io' };
  held.client = fakeSupabase({ news_items: [first, second] });
  const stories = await talkStories('SYN', [tag(first), tag(second)]);
  deepStrictEqual(stories.map(({ outlet, href }) => [outlet, href]), [
    ['TIKR, by way of Yahoo', first.url],
    ['Publisher unknown, by way of Yahoo', second.url],
  ]);
});
