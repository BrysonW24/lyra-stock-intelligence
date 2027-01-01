import checked from '../../../../tests/fixtures/news-verified-publisher-destinations.json';
import { expect, it } from 'vitest';
import { storyItem, type NewsRow } from '@/lib/intelligence-live';
import { development } from '../development';
import { storiesOnce } from '../one-story-once';

const url = 'https://wire.example/articles/90';
const story = (fields: Partial<NewsRow> = {}, ticker = 'BAY') => storyItem({
  headline: 'Bay Mills sells 90 units', source: 'Wire', url, published_at: '2026-11-11T19:00:00.000001Z', ...fields,
}, [ticker])!;

it('orders the original and the attributed copy, excluding a different company and keeping raw links', () => {
  const first = story({ payload: { original_url: url } });
  const copy = story({ source: 'Desk', url: 'https://desk.example/item/12?ref=a', payload: { original_url: url }, published_at: '2026-11-11T19:00:00.000002Z' });
  const other = story({ source: 'Wrong', payload: { original_url: url } }, 'ELSE');
  expect(development(copy, [other, copy, first]).map(e => [e.kind, e.url])).toEqual([
    ['Original article', url], ['Syndicated copy', copy.sourceUrl],
  ]);
});

it('does not infer authorship by time or suppress a contradictory amount', () => {
  const first = story({ headline: 'Bay Mills cuts 500 jobs in Leeds' });
  const other = (headline: string) => story({ source: 'Post', url: 'https://post.example/n/91', headline });
  const same = other('Bay Mills sheds 500 staff in Leeds');
  expect(storiesOnce([first, same]).groups[0]!.headlineLinks[0]).toMatchObject({ url: same.sourceUrl, relatedTitle: same.headline });
  expect(development(first, [same]).map(e => e.kind)).toEqual(['Report', 'Report']);
  for (const title of ['Bay Mills sheds 50 staff in Leeds', 'Bay Mills sheds 500 staff in York', 'Bay Mills may cut 500 jobs in Leeds']) {
    expect(storiesOnce([first, other(title)]).groups).toHaveLength(2);
  }
});

it('marks the old version even on a bookmarked page', () => {
  const first = story();
  const fixed = story({ headline: 'Correction: Bay Mills sells 9 units', url: url + '/correction', published_at: '2026-11-11T19:00:00.000002Z' });
  expect(development(first, [fixed]).map(e => e.kind)).toEqual(['Superseded', 'Correction']);
});

it('replays the twenty checked destinations through the feed adapter', () => {
  expect(checked).toHaveLength(20);
  const names = new Map([['fool.com', 'The Motley Fool'], ['247wallst.com', '24/7 Wall St.'], ['tikr.com', 'TIKR']]);
  for (const { sourceUrl, outletHost, destinationUrl } of checked) {
    expect(new URL(destinationUrl).hostname).toBe(outletHost);
    const outlet = names.get(outletHost.replace(/^www\./, ''));
    expect(outlet).toBeTruthy();
    expect(story({ source: 'Yahoo', source_domain: outletHost, url: sourceUrl })).toMatchObject({ opensAt: outlet, sourceUrl });
  }
});

it('orders actual metadata separately from the report and the observed edit', () => {
  const row = story({ payload: { event_at: '2026-11-10T15:03:00Z', publisher_updated_at: '2026-11-11T20:00:00Z',
    edited: { seen_at: '2026-11-11T22:00:00Z' } } });
  expect(development(row, []).map(e => e.kind)).toEqual(['Event', 'Report', 'Publisher update', 'Edit observed']);
});

it('withholds both claims when a correction and a report are simultaneous', () => {
  const first = story();
  const fixed = story({ headline: 'Correction: Bay Mills sells 9 units' });
  for (const row of [first, fixed]) {
    const entries = development(row, [first, fixed]);
    expect(entries.map(e => e.kind)).toEqual(['Disputed', 'Disputed']);
    expect(entries.every(e => e.title === 'Wording withheld')).toBe(true);
  }
});

it('recognizes an issuer-prefixed correction and leaves ordinary market wording alone', () => {
  const first = story();
  const fixed = story({ headline: 'BAY Correction - Bay Mills sells 9 units', url: url + '/correction', published_at: '2026-11-11T19:00:00.000002Z' });
  const ordinary = story({ headline: 'Bay Mills discusses a market correction', url: url + '/market' });
  expect(storiesOnce([first, fixed]).groups.map(g => g.primary.id)).toEqual([fixed.id]);
  expect(development(first, [fixed, ordinary]).map(e => e.kind)).toEqual(['Superseded', 'Correction']);
  expect(development(ordinary, []).map(e => e.kind)).toEqual(['Report']);
});

it('groups an explicitly credited rewrite and preserves links across the feed', () => {
  const first = story({ headline: 'Bay Mills sells 90 units to Dents', url });
  const copy = story({
    headline: 'Dents acquires new equipment', source: 'Desk', url: 'https://desk.example/item/13?ref=copy',
    payload: { original_url: url + '?utm_source=desk' }, published_at: '2026-11-11T19:20:00Z',
  });
  const match = storiesOnce([first, copy]).groups;
  expect(match).toHaveLength(1);
  expect(match[0]).toMatchObject({
    primary: { id: copy.id },
    headlineLinks: [{ credit: 'Credited original', url, relatedTitle: first.headline }],
  });
  expect(development(first, [copy]).map(e => e.kind)).toEqual(['Credited original', 'Syndicated copy']);
});

it.each(['https://wire.example/', 'https://wire.example/live', 'https://finnhub.io/api/news?id=91'])(
  'does not treat a non-article credit as syndication evidence at %s', (address) => {
    const first = story({ headline: 'Bay Mills points to the source', url: address });
    const other = story({ headline: 'A different report', url: 'https://desk.example/item/13', payload: { original_url: address } });
    expect(storiesOnce([first, other]).groups).toHaveLength(2);
    expect(development(other, [first]).map(e => e.kind)).toEqual(['Report']);
  },
);

it('keeps a publisher date at calendar precision when it supplies no clock time', () => {
  const article = story({ payload: { event_at: '2026-09-30', publisher_updated_at: '2026-11-12' } });
  expect(development(article, []).map(({ at, kind, dayOnly }) => [at, kind, dayOnly])).toEqual([
    ['2026-09-30', 'Event', true],
    [article.publishedAt, 'Report', false],
    ['2026-11-12', 'Publisher update', true],
  ]);
  expect(development({ ...article, eventAt: '2026-02-29' }, []).map(e => e.kind)).not.toContain('Event');
});

it('bounds edits by the article read at source precision, falling back to feed time only when needed', () => {
  const read = '2026-11-11T20:00:00.000002Z';
  const later = '2026-11-11T20:00:00.000003Z';
  const kinds = (stamp: string, updated_at?: string, feed?: string) => development(story({
    updated_at, payload: { publisher_updated_at: stamp, edited: { seen_at: stamp } },
  }), [], feed).map(e => e.kind);
  expect(kinds(later, read)).toEqual(['Report']);
  expect(kinds(later, undefined, read)).toEqual(['Report']);
  // Both are at the exact read instant. The existing timeline breaks ties by entry ID.
  expect(kinds(read, read, '2026-11-11T19:15:00Z')).toEqual(['Report', 'Edit observed', 'Publisher update']);
  expect(kinds('2026-11-12', read)).toEqual(['Report']);
  expect(kinds('2026-11-11', read)).toEqual(['Report', 'Publisher update']);
});
