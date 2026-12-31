import { describe, expect, it } from 'vitest';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { sourceCount } from '../source-count';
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
    it('keeps separate events when an outlet reuses its live address', () => {
      const live = 'https://press.example/live';
      const opened = article('FGH opens West plant', live, first);
      const hired = article('FGH names new finance chief', live, last);
      expect(read([opened, hired])).toEqual([live, live]);
      if (name === 'story') {
        const facts = story([opened, hired]);
        expect(new Set(facts.map((fact) => fact.id)).size).toBe(2);
        expect(facts.every((fact) => /^headline:https:\/\/press\.example\/live:[0-9a-f]{16}$/.test(fact.id))).toBe(true);
      }
    });

    it('keeps unresolved attribution from two publishers at one address', () => {
      const report = article('FGH wins federal contract', link, first);
      expect(read([report, { ...report, source: 'Other News', at: last }])).toEqual([link, link]);
      if (name === 'story') {
        const facts = story([report, { ...report, source: 'Other News', at: last }]);
        expect(new Set(facts.map((fact) => fact.id)).size).toBe(2);
        expect(facts.every((fact) => /^headline:https:\/\/press\.example\/local\/cedar-377:[0-9a-f]{16}$/.test(fact.id))).toBe(true);
      }
    });
    it('keeps the ordinary URL fact id when its address is unique', () => {
      if (name === 'story') expect(story([article('FGH opens West plant', link)])[0]?.id).toBe(`headline:${link}`);
    });

    it('lets an explicit same-outlet correction with a child query replace its earlier link', () => {
      const old = article('FGH reports 12 million units shipped', 'https://press.example/article/cedar-377', first);
      const corrected = article('Correction: FGH reports 10 million units shipped', old.url + '?corrected=1', last);
      expect(read([old, corrected])).toEqual([corrected.url]);
    });
    it('replaces a materially contradictory report at a dedicated correction path', () => {
      const original = article('FGH reports profit of $8 million', 'https://press.example/article/cedar-377', first);
      const correction = article('Correction: FGH reports loss of $8 million', original.url + '/correction', last);
      expect(read([original, correction])).toEqual([correction.url]);
    });
    it('does not let a correction flag on a rolling page erase another event', () => {
      const live = 'https://press.example/live';
      const old = article('FGH opens West plant', live, first);
      const corrected = article('Correction: FGH reports 10 million units shipped', live + '?corrected=1', last);
      expect(read([old, corrected])).toEqual([corrected.url, old.url]);
    });
    it('does not treat a generic updated flag as a correction to another report', () => {
      const old = article('FGH opens West plant', 'https://press.example/article/cedar-377', first);
      const update = article('Correction: FGH names a new finance chief', old.url + '?updated=1', last);
      expect(read([old, update])).toEqual([update.url, old.url]);
    });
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

    // Synthetic examples distinct from the original replay. A repeat keeps
    // the preferred link byte-for-byte. A second report keeps both in publication order.
    it.each([
      ['FGH expands Tallinn campus', 'FGH Expands Tallinn Campus', 'https://outlet.test/story/new'],
      ['FGH opens Derby mill', 'FGH opens Derby mill', 'https://desk.test/story/mill'],
      ['FGH proposes Prague terminal', 'FGH PROPOSES PRAGUE TERMINAL.', 'https://desk.test/story/airport'],
    ])('recognises a short issuer headline with a named subject in sentence case: %s', (old, latest, url) => {
      expect(read([article(old, link, first), article(latest, url, last, 'New Desk')])).toEqual([url]);
    });

    it.each([
      ['FGH shipyard contracts signed', 'FGH signs shipyard contracts', '?ref=rss'],
      ['FGH changes export plan', 'FGH revises export plan', '?ref=newsletter'],
      ['FGH completes airport expansion', 'FGH completes the airport expansion', '#details'],
      ['FGH awards Turin project', 'FGH awards Turin project contract', '#summary'],
    ])('keeps the exact latest deep link on a dedicated article page: %s', (a, b, suffix) => {
      const base = 'https://desk.test/stories/284';
      expect(read([article(a, base, first), article(b, base + suffix)])).toEqual([base + suffix]);
    });

    it.each([
      ['FGH announces business award', 'FGH Announces Business Award'],
      ['FGH Files Court Motion', 'FGH FILES COURT MOTION'],
      ['FGH holds investor briefing', 'FGH holds investor briefing'],
      ['FGH opens Boston depot', 'FGH opens Austin depot'],
      ['FGH starts Detroit production', 'FGH suspends Detroit production'],
      ['FGH installs Calgary facility', 'FGH may install Calgary facility'],
    ])('preserves independent short or changed reports: %s', (a, b) => {
      const url = 'https://outlet.test/story/new';
      expect(read([article(a, link, first), article(b, url, last, 'New Desk')])).toEqual([url, link]);
    });

    it.each([
      ['/stories/83', '?ref=disclosure-238', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/stories/83', '?ref=feed&ref=article-201', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/stories/83', '?ref=share&id=7', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/live/stories/83', '#section', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/stories/83', '#entry-1', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/stories/83', '#/item', 'FGH opens Milan plant', 'FGH starts Milan plant'],
      ['/stories/83', '#details', 'FGH orders 15 Toronto buses', 'FGH orders 50 Toronto buses'],
      ['/stories/83', '#overview', 'FGH plans an Ohio unit', 'FGH cancels Ohio unit'],
      ['/stories/83', '#summary', 'FGH escalates union dispute', 'FGH settles union dispute'],
      ['/stories/83', '#details', 'FGH makes a new investment', 'FGH files a new complaint'],
      ['/stories/83', '#details', 'FGH reports mine sale', 'FGH denies mine sale'],
      ['/stories/83', '#details', 'FGH opens Milan plant', 'FGH closes Milan plant'],
      ['/stories/83', '#details', 'FGH seeks lease extension', 'FGH receives lease extension'],
      ['/news/today', '#recap', 'FGH wins port contract', 'FGH wins port facility contract'],
      ['/stories/83', '#details', 'FGH confirms mine sale', 'FGH confirms mine sale?'],
    ])('does not treat a different target or claim as a revision: %s%s %s', (path, suffix, a, b) => {
      const base = 'https://desk.test' + path;
      expect(read([article(a, base, first), article(b, base + suffix)])).toEqual([base + suffix, base]);
    });

    it('keeps two deep links, a different desk and a stale match separate', () => {
      const base = 'https://desk.test/stories/a221';
      const a = article('FGH approves Madrid expansion', base, first);
      const b = article('FGH supports Madrid expansion', base + '#details');
      expect(read([{ ...a, url: base + '#intro' }, b])).toHaveLength(2);
      expect(read([{ ...a, source: 'Morning Journal' }, b])).toHaveLength(2);
      expect(read([{ ...a, at: day + 'T09:00:00Z' }, b])).toHaveLength(2);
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

it('does not use a bare link to collapse two different anchored updates on the same page', () => {
  const url = 'https://desk.test/news/91';
  const title = 'FGH reports plant inspections';
  const links = [url, url + '#safety', url + '#legal'];
  expect(readers.wire(links.map((link) => article(title, link)))).toEqual(links);
});

// Boundary fixtures use only the source fields this intake actually keeps:
// publishedAt/at, publisher, title and outward URL. There is no trusted
// updatedAt, canonical wire ID or correction-parent ID in this contract.
it('keeps a different same-publisher article when numeric path suffixes match', () => {
  const a = article('FGH opens a new laboratory', 'https://press.example/business/731', first, 'Local Press');
  const b = article('FGH appoints a new auditor', 'https://press.example/technology/731', last, 'Local Press');
  for (const read of Object.values(readers)) expect(read([a, b])).toEqual([b.url, a.url]);
});

it('does not let a future-dated correction rewrite a story at the frozen cutoff', () => {
  const original = article('FGH opens a new production line', link, first);
  const correction = article('Correction: FGH to study possible line', link + '/correction', '2026-12-18T01:00:00Z');
  expect(story([original, correction]).map((fact) => fact.source.url)).toEqual([link]);
});

it('does not let a stale labelled correction suppress a newer report', () => {
  const original = article('FGH reports new test capacity', link, last);
  const unrelated = article('Correction: FGH reports new test capacity', link + '/correction', '2026-12-15T18:00:00Z');
  expect(readers.wire([original, unrelated])).toHaveLength(2);
});

// Unresolved syndication must not become proven identity from a headline or numeric suffix.
it('keeps cross-outlet same-subject text with unlinked origin URLs', () => {
  const firstPost = article('FGH reports a proposed orbital test schedule', 'https://wire.example/story/102', first, 'Wire Desk');
  const secondPost = article('FGH reports a revised orbital test schedule', 'https://regional.example/story/102', last, 'Regional News');
  for (const read of Object.values(readers)) expect(read([firstPost, secondPost])).toEqual([secondPost.url, firstPost.url]);
});

it('keeps a separate later same-subject update without a correction-parent link', () => {
  const old = article('FGH reports a new orbital test schedule', 'https://press.example/story/102', first);
  const update = article('FGH reports a revised orbital test schedule', 'https://press.example/story/103', last);
  for (const read of Object.values(readers)) expect(read([old, update])).toEqual([update.url, old.url]);
});

describe('other outlets using the same detailed headline', () => {
  const title = 'FGH reports a revised orbital test schedule';
  const a = article(title, 'https://wire.example/story/102', first, 'Wire Desk');
  const b = article(title, 'https://regional.example/story/102', last, 'Regional News');
  const c = article('FGH opens the Shanghai factory', 'https://local.example/103', '2026-12-17T18:10:00Z', 'Local');
  const both = (reports: StoryHeadline[]) => [
    story(reports).map((f) => ({ url: f.source.url, links: f.headlineLinks })),
    buildLiveWire([], reports.map(item), [], false, false).map((f) => ({ url: f.url, links: f.headlineLinks })),
  ];

  it('keeps both original addresses without using the second story slot or claiming an extra source', () => {
    for (const reports of [[a, b, c], [c, b, a]]) {
      for (const rows of both(reports)) {
        expect(rows.map(({ url }) => url)).toEqual([b.url, c.url]);
        expect(rows[0]?.links).toEqual([{ name: a.source, url: a.url, publishedAt: first }]);
        expect(rows[1]?.links).toBeUndefined();
      }
      const selected = story(reports)[0]!;
      expect(selected.moreSources).toBeUndefined();
      expect(sourceCount(selected)).toBe(1);
    }
  });

  it('keeps publication times five hours apart and never reintroduces a corrected source', () => {
    const earlier = { ...a, at: '2026-12-17T13:30:00Z' };
    const correction = article('Correction: FGH reports a revised orbital test schedule', a.url + '/correction', c.at, a.source);
    for (const rows of both([earlier, b])) expect(rows[0]?.links?.[0]?.url).toBe(earlier.url);
    for (const rows of both([a, correction, b])) {
      expect(rows.map((r) => r.url)).toEqual([b.url, correction.url]);
      expect(rows.flatMap((r) => r.links ?? [])).toEqual([]);
    }
  });

  it('shows each alternate address once and refuses unrelated claims and credentialed links', () => {
    for (const rows of both([a, a, { ...a, url: a.url + '?utm_source=test' }, b])) {
      expect(rows[0]?.links?.map((s) => s.url)).toEqual([a.url]);
    }
    for (const variant of [{ ...a, headline: title + '?' }, { ...a, url: 'https://user@wire.example/102' }]) {
      for (const rows of both([variant, b])) expect(rows.flatMap((r) => r.links ?? [])).toHaveLength(0);
    }
  });
});
