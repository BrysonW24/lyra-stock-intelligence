import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { composeStory } from '@/lib/market-story/compose';
import { sourceCount } from '@/lib/market-story/source-count';
import type { StoryHeadline } from '@/lib/market-story/build-facts';

const day = '2026-12-17';
const zone = 'Australia/Sydney';
const en = {
  headline: 'RDM opens first shipping terminal in Dublin', source: 'Harbour Desk',
  url: 'https://en.harbour.example/news/402', at: day + 'T16:05:00Z',
};
const ga = { ...en, url: 'https://ga.harbour.example/news/402', at: day + 'T16:10:00Z' };
const authority = {
  headline: 'RDM receives a permit for three berths in Dublin', source: 'Port Authority',
  url: 'https://port.example/minutes/33', at: day + 'T16:00:00Z',
};
function story(headlines: StoryHeadline[]) {
  return composeStory({
    now: new Date(day + 'T21:15:00Z'), timeZone: zone, snapshot: null, held: [], watched: ['RDM'],
    signals: [{ symbol: 'RDM', companyName: 'Red Marine', priceChange1d: 5, lastUpdated: day + 'T21:00:00Z',
      move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
    previousCloseAt: '2026-12-16T21:00:00Z', headlines, official: [], crossovers: [], catalysts: [],
  });
}
const links = (items?: { url: string }[]) => items?.map(l => l.url) ?? [];
const readers = {
  Wire: (input: StoryHeadline[]) => buildLiveWire([], input.map(h => ({
    ...demoIntelligenceFeed[0]!, headline: h.headline, sourceName: h.source, sourceUrl: h.url, publishedAt: h.at, tickers: ['RDM'],
  })), [], false, false, false, false, day).flatMap(r => [r.url, ...links(r.headlineLinks)]).sort(),
  Story: (input: StoryHeadline[]) => story(input).beats.find(b => b.beat === 'why')!.facts
    .flatMap(f => [f.source.url, ...links(f.headlineLinks)]).sort(),
};

for (const [name, urls] of Object.entries(readers)) {
  it(name + ' preserves both localized addresses plus independent minutes when another desk carries the headline', () => {
    const other = { ...en, source: 'Local Desk' };
    deepStrictEqual(urls([other, ga, authority]), [other.url, ga.url, authority.url].sort());
  });

  it(name + ' preserves both localized addresses plus independent minutes with a single desk attribution', () => {
    deepStrictEqual(urls([en, ga, authority]), [en.url, ga.url, authority.url].sort());
  });
}

it('the alternate publisher is a reading link and adds no corroboration', () => {
  const result = story([ga, { ...en, source: 'Local Desk' }, authority]);
  const why = result.beats.find(b => b.beat === 'why')!.facts;
  deepStrictEqual(why.map(f => [f.source.name, sourceCount(f), f.moreSources ?? []]),
    [['Harbour Desk', 1, []], ['Port Authority', 1, []]]);
  deepStrictEqual(result.sources.map(s => s.name).sort(), ['Harbour Desk', 'Lyra scan', 'Port Authority']);
  deepStrictEqual(result.beats.find(b => b.beat === 'agree')!.facts, []);
});
