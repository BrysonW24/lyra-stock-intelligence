import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { buildFacts, type StoryHeadline } from '@/lib/market-story/build-facts';
import { distinctReports } from '@/lib/market-story/distinct-reports';
import { sourceCount } from '@/lib/market-story/source-count';

const day = '2026-01-15';
const close = day + 'T21:00:00Z';
const original = {
  headline: 'AZZ shipment was 80 units as markets rose', source: 'North',
  url: 'https://north.example/articles/11', at: day + 'T15:00:00Z',
};
const fix = { ...original, headline: 'Correction: shipment was 8 units as markets rose', at: day + 'T15:10:00Z' };
const south = {
  headline: 'AZZ signed a distribution agreement in Stockholm', source: 'South',
  url: 'https://south.example/articles/89', at: day + 'T14:50:00Z',
};

function facts(headlines: StoryHeadline[]) {
  return buildFacts({
    now: new Date(day + 'T21:15:00Z'), timeZone: 'America/New_York', previousCloseAt: '2026-01-14T21:00:00Z',
    snapshot: { source: 'live', capturedAt: close, regime: 'neutral', sp500ChangePct: 1.5, days: { sp500: day },
      nasdaqChangePct: null, dowChangePct: null, vixPrice: null, vixChangePct: null, oilChangePct: null,
      yield10yChangePct: null, goldChangePct: null },
    signals: [{ symbol: 'AZZ', companyName: 'Azure Zenith', priceChange1d: 5, lastUpdated: close,
      move: { day, open: false }, score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
    headlines, watched: ['AZZ'], held: [], official: [], crossovers: [], catalysts: [],
  }).filter(f => f.kind === 'headline');
}
const quotes = (rows: StoryHeadline[]) => facts(rows).map(f => f.quote);

it('keeps a single original and withholds only the superseded figure in a verified pair', () => {
  deepStrictEqual(quotes([original]), [original.headline]);
  deepStrictEqual(facts([fix]).map(f => [f.quote, f.symbols]), [[fix.headline, []]]);
  for (const rows of [[original, fix], [fix, original]]) {
    deepStrictEqual(facts(rows).map(f => [f.quote, f.symbols]), [[fix.headline, []]]);
  }
});

it('does not assign an unnamed correction to one of three versions or another publisher', () => {
  const other = { ...original, headline: 'BXX shipment was 80 units', at: day + 'T14:55:00Z' };
  deepStrictEqual(quotes([original, other, fix]), [fix.headline, original.headline]);
  deepStrictEqual(quotes([original, { ...fix, source: 'East' }]), [fix.headline, original.headline]);
  deepStrictEqual(quotes([original, { ...fix, url: fix.url + '?id=9' }]), [fix.headline, original.headline]);
});

it('keeps the independent report and its raw reading link without adding corroboration', () => {
  const west = { ...south, source: 'West', url: 'https://west.example/news/14?utm_source=mail#share', at: day + 'T14:40:00Z' };
  const shown = facts([original, west, { ...fix, source: 'NORTH', url: fix.url + '?gclid=x' }, south]);
  deepStrictEqual(shown.map(f => [f.quote, f.source.url, sourceCount(f)]),
    [[fix.headline, fix.url + '?gclid=x', 1], [south.headline, south.url, 1]]);
  deepStrictEqual(shown[1]?.headlineLinks, [{ name: west.source, url: west.url, publishedAt: west.at }]);
});

it('withholds tied figures in either order and leaves the unrelated publisher visible', () => {
  const tied = { ...fix, at: '2026-01-15T10:00:00-05:00' };
  for (const rows of [[original, tied, south], [south, tied, original]]) {
    deepStrictEqual(quotes(rows), [south.headline]);
  }
});

it('keeps a different issuer at the same permalink when the first issuer has a disputed correction', () => {
  const row = { title: original.headline, publisher: original.source, url: original.url, publishedAt: original.at, symbols: ['AZZ'] };
  const tied = { ...row, title: 'Correction: AZZ shipment was 8 units as markets rose' };
  const earlier = { ...tied, publishedAt: day + 'T14:30:00Z' };
  const other = { ...row, title: 'BXX shipment was 80 units as markets rose', symbols: ['BXX'] };
  deepStrictEqual(distinctReports([earlier, row, other, tied], r => r), [other]);
});
