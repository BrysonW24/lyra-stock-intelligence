import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countRows, LAST, NOW, refusing, storyRows } from '@/components/tickers/__tests__/talk-fixtures';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import { lastDrawn, readStoryCounts, readTalkedToday, readTopStories, yesterdayInNewYork } from '@/lib/news/read-talk';

const held = vi.hoisted(() => ({ counts: null as unknown, stories: null as unknown }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => held.counts }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.stories }));
vi.mock('@/lib/cache', () => ({ cached: (_key: string, _seconds: number, read: () => Promise<unknown>) => read() }));

const holds = (...rows: ReturnType<typeof countRows>[]) => { held.counts = fakeSupabase({ company_story_days: rows.flat() }); };

beforeEach(() => { held.counts = null; held.stories = null; });

describe('the counted days', () => {
  it('are read for the names asked about, from the day asked', async () => {
    holds(countRows('NVDA', 3), countRows('AMD', 1));
    const counts = await readStoryCounts(['nvda', 'ZZZ'], '2026-12-20');
    expect(counts).toEqual(new Map([['NVDA', [{ day: '2026-12-20', stories: 1 }, { day: '2026-12-21', stories: 3 }, { day: LAST, stories: 3 }]]]));
  });

  it('gives a second share class the count of the company', async () => {
    holds(countRows('GOOGL', 4));
    const counts = (await readStoryCounts(['GOOG', 'GOOGL'], LAST)) as Map<string, unknown>;
    expect(counts.get('GOOG')).toEqual([{ day: LAST, stories: 4 }]);
    expect(counts.get('GOOGL')).toEqual(counts.get('GOOG'));
  });

  it('never sets days counted by two rules against each other', async () => {
    holds(countRows('NVDA', 3).map((row) => (row.day < '2026-12-21' ? row : { ...row, rule: 2 })));
    expect(((await readStoryCounts(['NVDA'], '2026-12-01')) as Map<string, unknown[]>).get('NVDA')).toHaveLength(2);
  });

  it('tells nothing counted from a read that failed', async () => {
    expect(await readStoryCounts(['NVDA'], LAST)).toBe('none');
    held.counts = refusing({ code: 'PGRST205', message: 'not in the schema cache' });
    expect(await readStoryCounts(['NVDA'], LAST)).toBe('none');
    held.counts = refusing({ message: 'timeout' });
    expect(await readStoryCounts(['NVDA'], LAST)).toBe('unread');
  });

  it('ends the picture on the last day counted, or yesterday once the count is behind', () => {
    expect(yesterdayInNewYork(NOW)).toBe(LAST);
    // Four in the morning UTC is still the evening before in New York.
    expect(yesterdayInNewYork(new Date('2026-12-23T04:00:00Z'))).toBe('2026-12-21');
    expect([lastDrawn(LAST, NOW), lastDrawn('2026-12-21', NOW), lastDrawn('2026-12-18', NOW)]).toEqual([LAST, '2026-12-21', LAST]);
  });
});

describe("Home's names", () => {
  it('are the ones above their own usual on the last day, with how many names were counted', async () => {
    holds(countRows('CRV', 1, { [LAST]: 9 }), countRows('AXM', 8, { [LAST]: 26 }), countRows('TSR', 2), countRows('BIG', 40));
    const talked = (await readTalkedToday(NOW))!;
    expect({ ...talked, names: talked.names.map(({ symbol, stories, usual }) => [symbol, stories, usual]) }).toEqual({ day: LAST, counted: 4, names: [['CRV', 9, 1], ['AXM', 26, 8]] });
  });

  it('are none on a quiet day, which is an answer', async () => {
    holds(countRows('TSR', 2), countRows('BIG', 40));
    expect(await readTalkedToday(NOW)).toEqual({ day: LAST, counted: 2, names: [] });
  });

  it('are not given until 30 days are counted, or once the count is days old, or when the read is slow or fails', async () => {
    holds(countRows('CRV', 1, { [LAST]: 9 }, 20));
    expect(await readTalkedToday(NOW)).toBeNull();
    holds(countRows('CRV', 1, { [LAST]: 9 }));
    expect(await readTalkedToday(new Date('2026-12-27T15:00:00Z'))).toBeNull();
    held.counts = refusing({ message: 'timeout' });
    expect(await readTalkedToday(NOW)).toBeNull();
    held.counts = { from: () => { const query: object = new Proxy({}, { get: (_target, key) => (key === 'then' ? () => undefined : () => query) }); return query; } };
    expect(await readTalkedToday(NOW, 20)).toBeNull();
  });
});

it("finds each name's newest headline of one New York day, and leaves out a name with none", async () => {
  held.stories = fakeSupabase(storyRows());
  expect((await readTopStories(['NVDA', 'AMD'], LAST)).get('NVDA')).toMatchObject({ headline: 'Lantern 2026-12-22 item 2', source: 'Lantern' });
  expect([...(await readTopStories(['NVDA', 'AMD'], '2026-12-19')).keys()]).toEqual([]);
  held.stories = refusing({ message: 'timeout' });
  expect((await readTopStories(['NVDA'], LAST)).size).toBe(0);
});
