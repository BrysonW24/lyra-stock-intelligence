/** A story the feed has moved past still opens at its own address: found by its words, then proved by the address's hash. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { slugId, storyItem } from '@/lib/intelligence-live';
import { readStoredDevelopment, readStoredStory, storyFilter } from '@/lib/news/stored-story';
import { development } from '@/lib/news/development';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

type Row = Record<string, string | null>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, { data?: unknown[]; error?: unknown }>, client: null as null | { from: (name: string) => unknown }, asked: [] as string[], none: false }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => db.none ? null : db.client ?? ({
    from: (table: string) => {
      db.asked.push(table);
      const query: Record<string, unknown> = { then: (done: (answer: unknown) => void) => done({ data: null, error: null, ...db.tables[table] }) };
      for (const step of ['select', 'or', 'eq', 'order', 'limit']) query[step] = () => query;
      return query;
    },
  }),
}));

const AT = '2026-12-24T09:00:00+00:00';
const row = (over: Row = {}): Row => ({ headline: 'Chip maker beats, raises "guidance"', source: 'The Wall Street Journal', summary: 'What it says.', url: 'https://desk.example/1', published_at: AT, updated_at: AT, category: 'Earnings', ...over });
const tag = (ticker: string, over: Row = {}): Row => ({ ticker, headline: row().headline, source: row().source, published_at: AT, ...over });
const id = slugId(row().headline!, row().source!);
const stored = (news: Row[], tags: Row[]) => { db.tables = { news_items: { data: news }, ticker_news_map: { data: tags } }; };

afterEach(() => Object.assign(db, { tables: {}, client: null, asked: [], none: false }));

describe('readStoredStory', () => {
  it('opens the story with its companies', async () => {
    stored([row()], [tag('NVDA'), tag('AMD'), tag('NVDA')]);
    const read = await readStoredStory(id);
    expect(read).toMatchObject({ status: 'read', story: { id, tickers: ['NVDA', 'AMD'], headline: row().headline, sourceUrl: 'https://desk.example/1', publishedAt: AT } });
  });

  it('never opens another story whose words fit', async () => {
    stored([row({ headline: 'Chip maker beats, then raises "guidance"' })], [tag('NVDA')]);
    expect(await readStoredStory(id)).toEqual({ status: 'read', story: null });
  });

  it('guesses at neither of two stories under one headline', async () => {
    stored([row(), row({ url: 'https://desk.example/2', published_at: '2026-12-24T15:00:00+00:00' })], [tag('NVDA')]);
    expect(await readStoredStory(id)).toEqual({ status: 'read', story: null });
  });

  it('takes no company from another report of that headline, and shows no story without one', async () => {
    stored([row()], [tag('NVDA', { published_at: '2026-12-20T09:00:00+00:00' })]);
    expect(await readStoredStory(id)).toEqual({ status: 'read', story: null });
  });

  it.each(['news_items', 'ticker_news_map'])('says a failed read of %s failed, never that the story is gone', async (table) => {
    stored([row()], [tag('NVDA')]);
    db.tables[table] = { error: { code: '500' } };
    expect(await readStoredStory(id)).toEqual({ status: 'unavailable' });
  });

  it('reads nothing for an address that is not a stored story\'s, or with no database', async () => {
    for (const other of ['demo-1', 'live-', 'live-one-abc', 'live-a-b),id.gt.0,and(c-abc', `live-${'a-'.repeat(60)}abc`]) expect(await readStoredStory(other)).toEqual({ status: 'read', story: null });
    expect(db.asked).toEqual([]);
    db.none = true;
    expect(await readStoredStory(id)).toBeNull();
  });
});

describe('storyFilter', () => {
  it('asks for each place the outlet could end and the headline begin', () => {
    expect(storyFilter('live-seeking-alpha-chips-rise-1abc')).toBe(
      'and(source.ilike.*seeking*,headline.ilike.*alpha*chips*rise*),and(source.ilike.*seeking*alpha*,headline.ilike.*chips*rise*),and(source.ilike.*seeking*alpha*chips*,headline.ilike.*rise*)');
  });
});

it('opens the selected permalink after two same-title stories leave the feed', async () => {
  const second = row({ url: 'https://desk.example/2', published_at: '2026-12-24T15:00:00+00:00' });
  stored([row(), second], [tag('NVDA'), tag('AMD', { published_at: second.published_at })]);
  const selected = slugId(second.headline!, second.source!, second.url!);
  expect(await readStoredStory(selected)).toMatchObject({ story: { id: selected, tickers: ['AMD'], sourceUrl: second.url } });
});

it('reads corrections and credited articles from retained storage, with exact company tags', async () => {
  const original = { ...row(), id: 'original', url: 'https://desk.example/articles/1' };
  const correctionUrl = original.url + '/correction';
  const fix = { ...row({ headline: 'Correction: Chip maker cuts guidance', url: correctionUrl,
    published_at: '2026-12-24T11:00:00Z', updated_at: '2026-12-24T11:05:00Z' }), id: 'fix' };
  const copy = { ...row({ headline: 'New guidance from chip maker', source: 'Another Wire', url: 'https://wire.example/articles/17',
    published_at: '2026-12-24T12:00:00Z', updated_at: '2026-12-24T12:10:00Z' }),
    id: 'copy', payload: { original_url: original.url }, 'payload->>original_url': original.url };
  const tagged = [
    { ...original, ticker: 'NVDA' },
    { ...fix, ticker: 'NVDA' },
    { ...copy, ticker: 'AMD' },
  ];
  db.client = fakeSupabase({ news_items: [original, fix, copy], ticker_news_map: tagged });
  const item = storyItem(original, ['NVDA'])!;
  const reports = await readStoredDevelopment(item);
  expect(reports?.map(report => report.sourceUrl)).toEqual([correctionUrl]);
  expect(development(item, reports ?? []).map(entry => entry.kind)).toEqual(['Superseded', 'Correction']);
});

it('says the development read is incomplete when the tag lookup does not answer', async () => {
  const article = row({ url: 'https://desk.example/articles/1' });
  const dbRead = fakeSupabase({ news_items: [article] });
  db.client = { from: name => name === 'ticker_news_map'
    ? { select: () => { throw new Error('tag query down'); } }
    : dbRead.from(name) };
  expect(await readStoredDevelopment(storyItem(article, ['NVDA'])!)).toBeNull();
});
