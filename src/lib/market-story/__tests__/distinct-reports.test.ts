import { describe, expect, it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { composeStory } from '../compose';
import type { StoryHeadline, StoryInputs } from '../build-facts';

const day = '2026-12-17';
const first = '2026-12-17T13:00:00-05:00';
const last = '2026-12-17T18:30:00Z';
const link = 'https://press.example/local/cedar-377';
const article = (headline: string, url: string, at = last, source = 'Local Press'): StoryHeadline => ({ headline, source, url, at });
const now = new Date('2026-12-17T21:15:00Z');
function story(reports: StoryHeadline[], extra: Partial<StoryInputs> = {}) {
  return composeStory({
    now, timeZone: 'Australia/Sydney', snapshot: null, held: [], watched: ['FGH'],
    signals: [{ symbol: 'FGH', companyName: 'Fir Grove', priceChange1d: 4, lastUpdated: day + 'T21:00:00Z', move: { day, open: false },
      score: null, scoreDelta: null, status: 'no_signal', dataSource: 'live' }],
    previousCloseAt: '2026-12-16T21:00:00Z', headlines: reports, official: [], crossovers: [], catalysts: [], ...extra,
  }).beats.find((b) => b.beat === 'why')!.facts;
}
const item = (h: StoryHeadline) => ({
  ...demoIntelligenceFeed[0]!, headline: h.headline, publishedAt: h.at, sourceName: h.source, sourceUrl: h.url, tickers: ['FGH'],
});
const readers = {
  story: (reports: StoryHeadline[]) => story(reports).map((f) => f.source.url),
  wire: (reports: StoryHeadline[]) => buildLiveWire([], reports.map(item), [], false, false).map((row) => row.url),
};
for (const [name, read] of Object.entries(readers)) {
  describe(name, () => {
    it('keeps the newest address verbatim and reserves the other place for a different report', () => {
      const original = article('FGH publishes warehouse plans', link + '?id=17&utm_source=email', first);
      const update = article('New FGH plans published', link + '/?id=17&gclid=promo#share');
      const other = article('FGH declares dividend', link + '?id=18', day + 'T16:30:00Z');
      expect(read([original, other, update])).toEqual([update.url, other.url]);
    });

    it('requires a correction label and matching parent address before suppressing an earlier figure', () => {
      const old = article('FGH: exports up 25%', link, first);
      const correction = article('CORRECTION: FGH exports up 2.5%', link + '/correction');
      expect(read([old, correction])).toEqual([correction.url]);
      expect(read([old, { ...correction, url: link + '-other/correction' }])).toHaveLength(2);
      expect(read([old, { ...correction, headline: 'FGH discusses market correction' }])).toHaveLength(2);
    });

    it.each([['?id=7', '?id=9'], ['#entry-23', '#entry-24'], ['/earlier', '/later']])('preserves distinct originals %s and %s under the same generic title', (a, b) => {
      const title = 'FGH investor update';
      expect(read([article(title, link + a, first), article(title, link + b)])).toEqual([link + b, link + a]);
    });

    it('keeps distinct numbers, opposite signs and questions apart even across outlets', () => {
      const report = article('FGH reports a second quarter change of +2%', link, first);
      const copy = article('FGH REPORTS A SECOND QUARTER CHANGE OF +2%.', 'https://other.example/markets/abc', last, 'Other');
      expect(read([report, copy])).toEqual([copy.url]);
      for (const change of ['+2%?', '-2%', '+0.2%']) {
        expect(read([report, { ...copy, headline: report.headline.replace('+2%', change) }])).toHaveLength(2);
      }
      expect(read([report, { ...copy, at: day + 'T08:00:00Z' }])).toHaveLength(2);
    });

    it.each([
      ['FGH orders 380 tractors', 'FGH ORDERS 380 TRACTORS.'],
      ['FGH orders 380 tractors', 'FGH orders 380 tractors'],
      ['FGH secures long-term logistics rights', 'FGH secures long term logistics rights'],
      ['FGH acquires its largest competitor', 'FGH ACQUIRES ITS LARGEST COMPETITOR'],
      ['FGH withdraws proposal, cites protests', 'FGH withdraws proposal; cites protests'],
      ['FGH board meets: talks continue', 'FGH board meets - talks continue'],
    ])('recognises a reformatted wire copy of "%s" without consuming the next place', (original, formatted) => {
      const old = article(original, link, first);
      const latest = article(formatted, 'https://elsewhere.example/business/92?utm_medium=social', last, 'Elsewhere');
      const other = article('FGH closes Nevada factory', link + '/factory', day + 'T17:00:00Z');
      expect(read([old, latest, other])).toEqual([latest.url, other.url]);
      expect(read([old, { ...latest, at: day + 'T08:00:00Z' }])).toHaveLength(2);
    });

    it.each([
      ['FGH earnings update', 'FGH EARNINGS UPDATE'],
      ['FGH releases safety bulletin', 'FGH RELEASES SAFETY BULLETIN'],
      ['FGH releases Q1 bulletin', 'FGH RELEASES Q1 BULLETIN'],
      ['FGH releases 1Q bulletin', 'FGH RELEASES 1Q BULLETIN'],
      ['FGH issues annual report', 'FGH issues annual report'],
      ['FGH sells 30 aircraft', 'FGH sells 300 aircraft'],
      ['FGH to receive $35m payment', 'FGH to receive £35m payment'],
      ['FGH plans investment of 1,200 euros in venture', 'FGH plans investment of 1.200 euros in venture'],
      ['FGH expects operating margin of -5 percent', 'FGH expects operating margin of 5 percent'],
      ['FGH sells 80 aircraft', 'FGH might sell 80 aircraft'],
      ['FGH buys remaining class A-B notes today', 'FGH buys remaining class A B notes today'],
    ])('does not conflate generic wording or change the meaning of "%s"', (a, b) => {
      const old = article(a, link, first);
      const later = article(b, 'https://elsewhere.example/business/93', last, 'Elsewhere');
      expect(read([old, later])).toEqual([later.url, old.url]);
    });

    it('keeps separate bulletin pages and specific query or fragment targets despite title case', () => {
      const old = article('FGH announces new supply agreement', link, first);
      for (const url of [link + '-second', link + '#event', 'https://other.example/posts?id=33', 'https://other.example/live#entry']) {
        const newer = article(old.headline.toUpperCase(), url);
        expect(read([old, newer])).toEqual([newer.url, old.url]);
      }
    });
  });
}

it('never lets a late correction remove the news eligible at the close or an independent filing', () => {
  const original = article('FGH to open a new production line', link, first);
  const correction = article('Correction: FGH to study possible line', link + '/correction', day + 'T21:02:00Z');
  const official = [{ id: 'filing', publisher: 'Exchange', title: original.headline, url: 'https://exchange.example/record/37', at: last, symbols: ['FGH'] }];
  expect(story([original, correction], { official }).map((f) => f.source.url)).toEqual([official[0]!.url, link]);
});

it('keeps the other ticker in the wire and leaves examples and missing links alone', () => {
  const base = item(article('FGH and RST sign a distribution agreement', link));
  const other = { ...base, tickers: ['RST'] };
  expect(buildLiveWire([], [base, other], [], false, false)).toHaveLength(2);
  expect(buildLiveWire([], [base, base], [], true, false)).toHaveLength(2);
  const bare = { ...base, sourceUrl: undefined };
  expect(buildLiveWire([], [bare, bare], [], false, false)).toHaveLength(2);
});
