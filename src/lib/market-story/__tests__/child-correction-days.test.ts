import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { composeStory } from '@/lib/market-story/compose';
import type { StoryHeadline } from '@/lib/market-story/build-facts';

const day = '2026-12-17';
const permalink = 'https://daily.example/articles/65';
const previous = {
  headline: 'MYQ delivers 70 engines to Wales', source: 'Daily',
  url: permalink + '?utm_source=rss', at: '2026-12-16T22:00:00Z',
};
const update = { ...previous, headline: 'MYQ delivers 60 engines to Wales', url: permalink, at: day + 'T14:00:00Z' };
const fixed = {
  ...update, headline: 'Correction: MYQ delivers 6 engines to Wales',
  url: permalink + '/correction?utm_source=email', at: day + 'T15:00:00Z',
};
const mirror = { ...fixed, source: 'Bulletin', url: 'https://bulletin.example/news/33', at: day + 'T15:05:00Z' };
const separate = {
  headline: 'MYQ wins a repair contract in Madrid', source: 'Journal',
  url: 'https://journal.example/articles/65', at: '2026-12-16T21:45:00Z',
};
const detail = (h: StoryHeadline) => [h.headline, h.source, h.url, h.at, []];

const readers = {
  Wire: (headlines: StoryHeadline[]) => buildLiveWire([], headlines.map(h => ({
    ...demoIntelligenceFeed[0]!, headline: h.headline, sourceName: h.source, sourceUrl: h.url, publishedAt: h.at, tickers: ['MYQ'],
  })), [], false, false, false, false, day).map(r => [r.text, r.source, r.url, r.time, r.headlineLinks ?? []]),
  Story: (headlines: StoryHeadline[]) => composeStory({
    now: new Date(day + 'T21:15:00Z'), timeZone: 'America/New_York', snapshot: null, held: [], watched: ['MYQ'],
    signals: [{ symbol: 'MYQ', companyName: 'May Quay', priceChange1d: 5, lastUpdated: day + 'T21:00:00Z',
      move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
    previousCloseAt: '2026-12-16T21:00:00Z', headlines, official: [], crossovers: [], catalysts: [],
  }).beats.find(b => b.beat === 'why')!.facts.map(f =>
    [f.quote, f.source.name, f.source.url, f.source.publishedAt, f.headlineLinks ?? []]),
};

for (const [name, read] of Object.entries(readers)) {
  it(name + ' keeps the previous-day Journal report when Daily corrects two updates', () => {
    deepStrictEqual(read([previous, fixed, separate, update]), [detail(fixed), detail(separate)]);
  });

  it(name + ' respects the child query and preserves the other publisher with the same numeric path', () => {
    const query = { ...fixed, url: permalink + '?corrected=1&utm_source=email' };
    deepStrictEqual(read([query, previous, update, separate]), [detail(query), detail(separate)]);
  });

  const input = [separate, previous, update, fixed, mirror];
  for (const [order, rows] of Object.entries({ ordered: input, reversed: [...input].reverse() })) {
    it(name + ' preserves Journal when a later outlet repeats the child correction (' + order + ')', () => {
      deepStrictEqual(read(rows), [detail(mirror), detail(separate)]);
    });
  }
}
