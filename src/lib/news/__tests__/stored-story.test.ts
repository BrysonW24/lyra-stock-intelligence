/** A story the feed has moved past still opens at its own address: found by its words, then proved by the address's hash. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { slugId } from '@/lib/intelligence-live';
import { readStoredStory, storyFilter } from '@/lib/news/stored-story';

type Row = Record<string, string | null>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, { data?: unknown[]; error?: unknown }>, asked: [] as string[], none: false }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => db.none ? null : ({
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

afterEach(() => Object.assign(db, { tables: {}, asked: [], none: false }));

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
