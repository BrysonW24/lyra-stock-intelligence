import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import type { IntelligenceItem } from '@/lib/intelligence';
import type { StoryHeadline } from '@/lib/market-story/build-facts';
import { composeStory } from '@/lib/market-story/compose';
import { sourceCount } from '@/lib/market-story/source-count';

const day = '2026-01-15';
const old: StoryHeadline = {
  headline: 'AZZ ships 80 units to North station', source: 'North',
  url: 'https://north.example/articles/11', at: day + 'T15:00:00Z',
};
const corrected = { ...old, headline: 'Correction: AZZ ships 8 units to North station', at: day + 'T15:10:00Z' };
const wire = { ...corrected, source: 'Wire', url: 'https://wire.example/news/22', at: day + 'T15:20:00Z' };
const elsewhere = {
  ...old, headline: 'AZZ ships 80 units to South station', source: 'South',
  url: 'https://south.example/articles/11', at: day + 'T14:50:00Z',
};

function story(headlines: StoryHeadline[]) {
  return composeStory({
    now: new Date(day + 'T21:15:00Z'), timeZone: 'Australia/Sydney', snapshot: null, held: [], watched: ['AZZ'],
    signals: [{ symbol: 'AZZ', companyName: 'Azure Zenith', priceChange1d: 4, lastUpdated: day + 'T21:00:00Z',
      move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
    previousCloseAt: '2026-01-14T21:00:00Z', headlines, official: [], crossovers: [], catalysts: [],
  }).beats.find((beat) => beat.beat === 'why')!.facts;
}

function live(headlines: StoryHeadline[]) {
  const items = headlines.map((h): IntelligenceItem => ({
    id: h.url + h.at, headline: h.headline, sourceType: 'news', sourceName: h.source, sourceUrl: h.url,
    sourceDomain: new URL(h.url).hostname, publishedAt: h.at, tickers: ['AZZ'], category: 'Guidance',
    sentiment: 'neutral', summary: '', relevance: 'medium', hypeImpact: 'steady',
  }));
  return buildLiveWire([], items, [], false, false, false, false, day);
}

const readers = {
  'Live Wire': (rows: StoryHeadline[]) => live(rows).map((r) => [r.text, r.url, r.headlineLinks ?? []]),
  'Market Story': (rows: StoryHeadline[]) => story(rows).map((r) => [r.quote, r.source.url, r.headlineLinks ?? []]),
};
const primary = (h: StoryHeadline) => [h.headline, h.url, []];

for (const [name, read] of Object.entries(readers)) {
  it(name + ' keeps a correction at the same permalink and a separate report', () => {
    deepStrictEqual(read([old, elsewhere, corrected]), [primary(corrected), primary(elsewhere)]);
  });

  const rows = [old, elsewhere, corrected, wire];
  for (const [order, input] of Object.entries({ forward: rows, reverse: [...rows].reverse() })) {
    it(name + ' never revives a superseded claim after syndication (' + order + ')', () => {
      deepStrictEqual(read(input), [primary(wire), primary(elsewhere)]);
    });
  }

  it(name + ' retains the original link for matching headlines alongside a different destination', () => {
    const original = { ...old, url: old.url + '?utm_medium=email#share' };
    for (const headline of [old.headline, old.headline.toUpperCase() + '.']) {
      const copy = { ...wire, headline };
      deepStrictEqual(read([original, elsewhere, copy]), [
        [copy.headline, copy.url, [{ name: old.source, url: original.url, publishedAt: old.at }]],
        primary(elsewhere),
      ]);
    }
  });
}

it('a matching headline link adds no independent source to the fact', () => {
  const facts = story([old, { ...wire, headline: old.headline }]);
  deepStrictEqual(facts.map(sourceCount), [1]);
});
