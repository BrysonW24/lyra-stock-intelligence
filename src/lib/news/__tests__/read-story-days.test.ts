import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readStories, readStoryTags } from '../read-story-days';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.client }));

const READ = '2026-12-23T14:40:00.000Z';
const at = (minutes: number) => new Date(Date.parse(READ) - minutes * 60_000).toISOString();
const tag = (ticker: string, headline: string, minutes: number, source = 'Wire') => ({ ticker, headline, source, published_at: at(minutes) });
const story = (headline: string, minutes: number, source = 'Wire', url = `https://x.test/${headline.length}`) => ({ id: headline + source, headline, source, url, published_at: at(minutes) });
const read = (ticker: string) => ({ ticker, recent_count: 1, computed_at: READ });

beforeEach(() => { held.client = null; });

describe("every stored story of one company's last days read", () => {
  it('counts past one page of rows, and only its own', async () => {
    const own = Array.from({ length: 1203 }, (_, i) => tag('NVDA', `NVDA story ${i}`, i));
    held.client = fakeSupabase({ hype_scores: [read('NVDA')], ticker_news_map: [...own, tag('AMD', 'AMD story', 5)] });
    const found = await readStoryTags('NVDA');
    expect(found).toMatchObject({ status: 'read', readAt: READ });
    expect(found?.status === 'read' && found.tags.length).toBe(1203);
  });

  it('says a company never read is that, and not one with no stories', async () => {
    held.client = fakeSupabase({ hype_scores: [], ticker_news_map: [tag('OKTA', 'An old story', 5)] });
    expect(await readStoryTags('OKTA')).toEqual({ status: 'never' });
  });

  it("takes a second share class's read from the class it is counted under", async () => {
    held.client = fakeSupabase({ hype_scores: [read('GOOGL')], ticker_news_map: [tag('GOOG', 'Alphabet story', 5)] });
    expect(await readStoryTags('GOOG')).toMatchObject({ status: 'read', tags: [{ ticker: 'GOOG', headline: 'Alphabet story' }] });
  });

  it('is a failed read when either table does not answer, never a count of nought', async () => {
    const broken = { select: () => broken, eq: () => broken, gte: () => broken, order: () => broken, range: () => broken, limit: () => broken, then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: null, error: { code: '500' } }).then(done) };
    const good = fakeSupabase({ hype_scores: [read('MU')], ticker_news_map: [] });
    held.client = { from: (table: string) => (table === 'ticker_news_map' ? broken : good.from(table)) };
    expect(await readStoryTags('MU')).toEqual({ status: 'unavailable' });
    held.client = { from: () => broken };
    expect(await readStoryTags('INTC')).toEqual({ status: 'unavailable' });
  });
});

describe('the links of the stories a list shows', () => {
  it('keeps the order and the place of a story whose row is gone, and never takes a namesake from another outlet', async () => {
    held.client = fakeSupabase({ news_items: [story('Chips rise', 1, 'Wire', 'https://wire.test/a'), story('Chips rise', 2, 'Ledger', 'https://ledger.test/a')] });
    const rows = await readStories('NVDA', [tag('NVDA', 'Chips rise', 2, 'Ledger'), tag('NVDA', 'Gone', 1), tag('NVDA', 'Chips rise', 1)]);
    expect(rows!.map(({ tag: { source }, story: found }) => [source, found?.sourceUrl ?? null])).toEqual([['Ledger', 'https://ledger.test/a'], ['Wire', null], ['Wire', 'https://wire.test/a']]);
  });

  it('asks in small parts, so a long list never makes one long address', async () => {
    const many = Array.from({ length: 100 }, (_, i) => tag('NVDA', `Story ${i}`, i));
    const db = fakeSupabase({ news_items: many.map(({ headline }, i) => story(headline, i)) });
    const sizes: number[] = [];
    held.client = { from: (table: string) => {
      const query = db.from(table);
      const plain = query.in.bind(query);
      query.in = (column: string, values: unknown[]) => { sizes.push(values.length); return plain(column, values); };
      return query;
    } };
    expect((await readStories('NVDA', many))!.every(({ story: found }) => found !== null)).toBe(true);
    expect(sizes).toEqual([60, 40]);
  });
});

it('treats missing article information as incomplete coverage and refuses a foreign company tag', async () => {
  held.client = fakeSupabase({ hype_scores: [read('NVDA')], ticker_news_map: [tag('NVDA', '', 1)] });
  expect(await readStoryTags('NVDA')).toEqual({ status: 'unavailable' });
  expect(await readStories('NVDA', [tag('AMD', 'Unrelated report', 1)])).toBeNull();
});
