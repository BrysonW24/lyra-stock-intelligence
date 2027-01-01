import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { composeStory } from '@/lib/market-story/compose';
import { headlinesForStory } from '@/lib/market-story/load';
import { sourceCount } from '@/lib/market-story/source-count';
import type { StoryHeadline } from '@/lib/market-story/build-facts';

const day = '2026-12-17';
const title = 'LVQ opens a new testing centre in Perth';
const article = (n: number): StoryHeadline => ({
  headline: title, source: 'Desk ' + n,
  url: 'https://desk' + n + '.example/articles/81?utm_source=wire#share',
  at: day + 'T18:' + (50 - n) + ':00Z',
});
const edition = (h: StoryHeadline): StoryHeadline => ({
  ...h, at: h.at.replace('T18:', 'T17:'), url: h.url.split('?')[0] + '/?gclid=repeat&UTM_MEDIUM=email',
});
const toWire = (h: StoryHeadline) => ({
  ...demoIntelligenceFeed[0]!, headline: h.headline, publishedAt: h.at, sourceName: h.source, sourceUrl: h.url, tickers: ['LVQ'],
});
const story = (headlines: StoryHeadline[]) => composeStory({
  now: new Date(day + 'T21:15:00Z'), timeZone: 'Australia/Sydney', snapshot: null, held: [], watched: ['LVQ'],
  signals: [{ symbol: 'LVQ', companyName: 'Lake Valley', priceChange1d: 4, lastUpdated: day + 'T21:00:00Z',
    move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
  previousCloseAt: '2026-12-16T21:00:00Z', headlines, official: [], crossovers: [], catalysts: [],
}).beats.find((b) => b.beat === 'why')!.facts;

const readers = {
  Story: (input: StoryHeadline[]) => story(input).map(f => [f.source.url, f.headlineLinks ?? []]),
  Wire: (input: StoryHeadline[]) => buildLiveWire([], input.map(toWire), [], false, false, false, false, day)
    .map(r => [r.url, r.headlineLinks ?? []]),
};
const link = (h: StoryHeadline) => ({ name: h.source, url: h.url, publishedAt: h.at });
const [lead, ...others] = Array.from({ length: 12 }, (_, n) => article(n));
const distinct = { ...article(13), headline: 'LVQ closes a workshop in Hobart', url: 'https://local.example/news/3?id=17' };
const rows = [lead!, ...others].flatMap(h => [edition(h), h]).concat(distinct);

for (const [name, read] of Object.entries(readers)) {
  it(name + ' retains each publisher target once and leaves the unrelated article visible', () => {
    // A second feed names another desk on the same alternate permalink.
    const alias = { ...edition(others[0]!), source: 'Another feed label' };
    const expected = [[lead!.url, others.map(link)], [distinct.url, []]];
    for (const input of [[alias, ...rows], [...rows].reverse().concat(alias)]) {
      deepStrictEqual(read(input), expected);
    }
  });

  it(name + ' deduplicates tracking variants without dropping a second article query', () => {
    const a = { ...lead!, url: 'https://reports.example/news/4?id=72&utm_source=x' };
    const b = { ...a, url: 'https://reports.example/news/4?id=73', at: day + 'T18:35:00Z' };
    const copy = { ...a, at: day + 'T18:32:00Z', url: 'https://reports.example/news/4?gclid=old&id=72' };
    deepStrictEqual(read([copy, a, b]), [[a.url, []], [b.url, []]]);
  });
}

it('alternate reading links do not increase the count of independent sources', () => {
  deepStrictEqual(story(rows).map(sourceCount), [1, 1]);
});

it('attributes the Market Story source to the verified outlet and preserves the exact links', () => {
  const target = 'https://finnhub.io/api/news?id=12';
  const second = 'https://wire.example/articles/41?utm_source=article';
  const headlines = headlinesForStory([
    { title, source: 'Yahoo', source_domain: 'www.tikr.com', url: target, published_at: lead!.at },
    { title, source: 'Wire', url: second, published_at: others[0]!.at },
  ]);
  const [fact] = story(headlines);
  deepStrictEqual(fact!.source, {
    name: 'TIKR, by way of Yahoo', distributor: 'Yahoo', outlet: 'TIKR', url: target, publishedAt: lead!.at,
  });
  deepStrictEqual(fact!.headlineLinks, [{ name: 'Wire', url: second, publishedAt: others[0]!.at }]);

  const [unknown] = story(headlinesForStory([{ title, source: 'Yahoo', url: target, published_at: lead!.at }]));
  deepStrictEqual(unknown!.source.name, 'Publisher unknown, by way of Yahoo');
});

it('does not assign a headline to a company outside the verified article tags', () => {
  deepStrictEqual(story([{ ...lead!, tickers: ['OTHER'] }]), []);
  deepStrictEqual(story([{ ...lead!, tickers: ['LVQ'] }]).map(fact => fact.symbols), [['LVQ']]);
});

it('passes the stored original credit through Market Story and groups a credited rewrite', () => {
  const original = { title, source: 'Wire', url: 'https://wire.example/notes/81', published_at: others[0]!.at };
  const copy = {
    title: 'LVQ starts operations at the Perth test centre', source: 'Desk',
    url: 'https://desk.example/articles/42', published_at: lead!.at, payload: { original_url: original.url },
  };
  const facts = story(headlinesForStory([original, copy]));
  deepStrictEqual(facts.map(f => f.source.url), [copy.url]);
  deepStrictEqual(facts[0]!.headlineLinks, [{
    relatedTitle: original.title, credit: 'Credited original', name: original.source, url: original.url, publishedAt: original.published_at,
  }]);
});
