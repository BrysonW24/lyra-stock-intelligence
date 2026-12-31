/** Copies of one story whose addresses are the feed's own, or end in the article's number. All names are made up. */
import { describe, expect, it } from 'vitest';
import { groupReports } from '@/lib/market-story/distinct-reports';

const TITLE = 'Azure Zenith wins a five year satellite contract';
const feed = (id: string) => `https://finnhub.io/api/news?id=${id}`;
const story = (publisher: string, url: string, { title = TITLE, at = '10:00', symbols = ['AZTH'] } = {}) => ({ title, publisher, url, publishedAt: `2026-12-08T${at}:00Z`, symbols });
type Story = ReturnType<typeof story>;

/** The rows a reader sees, each with every address it opens, whichever story arrives first. */
function rows(a: Story, b: Story): string[][] {
  const [one, other] = [[a, b], [b, a]].map((items) => groupReports(items, (item) => item).map(({ primary, headlineLinks }) => [primary.url, ...headlineLinks.map(({ url }) => url)]));
  expect(other).toEqual(one);
  return one!;
}

describe('a story that comes with the feed’s own address', () => {
  it('is joined to another outlet’s copy, and both addresses still open', () => {
    expect(rows(story('North', feed('a1f0')), story('South', feed('b2e9'), { at: '10:20' }))).toEqual([[feed('b2e9'), feed('a1f0')]]);
  });

  it('is joined to a copy at the outlet’s own address', () => {
    expect(rows(story('North', feed('a1f0')), story('South', 'https://south.example/articles/1002', { at: '10:20' }))).toEqual([['https://south.example/articles/1002', feed('a1f0')]]);
  });

  it.each([
    ['one outlet, which can run two bulletins under one headline', story('North', feed('b2e9'), { at: '10:20' })],
    ['one outlet, its name spaced another way', story('No rth', feed('b2e9'), { at: '10:20' })],
    ['an outlet that is not named', story('', feed('b2e9'), { at: '10:20' })],
    ['other words', story('South', feed('b2e9'), { at: '10:20', title: 'Azure Zenith loses a five year satellite contract' })],
    ['another company', story('South', feed('b2e9'), { at: '10:20', symbols: ['OTHR'] })],
    ['more than six hours later', story('South', feed('b2e9'), { at: '16:01' })],
  ])('stays apart from %s', (_why, other) => {
    expect(rows(story('North', feed('a1f0')), other)).toHaveLength(2);
  });

  it('stays apart when the headline is too short to tell two events from one', () => {
    const title = 'Azure Zenith shares rise';
    expect(rows(story('North', feed('a1f0'), { title }), story('South', feed('b2e9'), { title, at: '10:20' }))).toHaveLength(2);
  });
});

describe('an address that ends in a query', () => {
  const north = story('North', 'https://north.example/articles/1097');

  it.each(['story?id=81', '?p=4410', 'read?article_id=x-81'])('is one article when the query is only its number: %s', (end) => {
    expect(rows(north, story('Lantern', `https://lantern.example/${end}`, { at: '10:15' }))).toHaveLength(1);
  });

  it('stays apart when one outlet runs both, or one is not named', () => {
    for (const publisher of ['North', '']) expect(rows(north, story(publisher, 'https://other.example/story?id=81', { at: '10:15' }))).toHaveLength(2);
  });

  it.each(['search?q=azure', 'story?id=latest', 'story?id=81&page=2', 'story?id=81#comments', 'api/news?category=space'])('is left alone when it may be a search or a changing page: %s', (end) => {
    expect(rows(north, story('Lantern', `https://lantern.example/${end}`, { at: '10:15' }))).toHaveLength(2);
  });
});
