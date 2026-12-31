import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import { readDayCounts, readUsualDays } from '../read-usual-days';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => held.client, createSupabaseServerClient: async () => null }));

const NOW = new Date('2026-12-23T15:40:00Z');
const row = (symbol: string, day: string, stories: number, rule = 1) => ({ symbol, day, stories, outlets: 1, rule });
const failing = (error: unknown) => {
  const query: Record<string, unknown> = { then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: null, error }).then(done) };
  for (const step of ['select', 'in', 'gte', 'order', 'range']) query[step] = () => query;
  return { from: () => query };
};

beforeEach(() => { held.client = null; });

describe('the saved daily counts of a company and its group', () => {
  it('reads its own days and the others of its group, never a name that was not asked for', async () => {
    held.client = fakeSupabase({ company_story_days: [row('NVDA', '2026-12-21', 9), row('AMD', '2026-12-21', 4), row('KO', '2026-12-21', 1), row('AMD', '2026-01-05', 7)] });
    expect(await readUsualDays('NVDA', ['NVDA', 'AMD'], NOW)).toEqual({
      status: 'read',
      own: [{ symbol: 'NVDA', day: '2026-12-21', stories: 9, outlets: 1 }],
      // A peer's days are read for 13 weeks only, so January's is not here.
      group: [{ symbol: 'AMD', day: '2026-12-21', stories: 4, outlets: 1 }],
    });
  });

  it('keeps to the newest counting rule, so days counted two ways are never set side by side', async () => {
    held.client = fakeSupabase({ company_story_days: [row('NVDA', '2026-12-18', 40, 1), row('NVDA', '2026-12-21', 9, 2), row('AMD', '2026-12-18', 4, 1)] });
    expect(await readUsualDays('NVDA', ['AMD'], NOW)).toEqual({ status: 'read', own: [{ symbol: 'NVDA', day: '2026-12-21', stories: 9, outlets: 1 }], group: [] });
  });

  it('reads a second share class from the one it is counted under, by its own name', async () => {
    held.client = fakeSupabase({ company_story_days: [row('GOOGL', '2026-12-21', 9)] });
    expect(await readUsualDays('GOOG', ['GOOG', 'GOOGL'], NOW)).toMatchObject({ status: 'read', own: [{ symbol: 'GOOG', stories: 9 }], group: [] });
  });

  it('says none while the table is not there or nothing is saved, and unread when a read fails', async () => {
    expect(await readUsualDays('NVDA', [], NOW)).toEqual({ status: 'none' });
    held.client = failing({ code: 'PGRST205', message: "Could not find the table 'public.company_story_days' in the schema cache" });
    expect(await readUsualDays('NVDA', ['AMD'], NOW)).toEqual({ status: 'none' });
    held.client = fakeSupabase({ company_story_days: [] });
    expect(await readUsualDays('NVDA', ['AMD'], NOW)).toEqual({ status: 'none' });
    held.client = failing({ code: '57014', message: 'canceling statement due to statement timeout' });
    expect(await readUsualDays('NVDA', ['AMD'], NOW)).toEqual({ status: 'unread' });
  });
});

describe('the saved daily counts of many names at once', () => {
  it('answers for every name asked, by the name asked, with no days for one that has none', async () => {
    held.client = fakeSupabase({ company_story_days: [row('NVDA', '2026-12-21', 9), row('NVDA', '2026-12-18', 3), row('GOOGL', '2026-12-21', 5), row('KO', '2026-12-21', 1), row('NVDA', '2026-01-05', 7)] });
    const read = await readDayCounts(['NVDA', 'GOOG', 'MU'], 120, NOW);
    if (read.status !== 'read') throw new Error(`it read as ${read.status}`);
    expect([...read.counts].map(([symbol, days]) => [symbol, [...days].map(([day, { stories }]) => [day, stories])])).toEqual([
      ['NVDA', [['2026-12-18', 3], ['2026-12-21', 9]]], ['GOOG', [['2026-12-21', 5]]], ['MU', []],
    ]);
  });

  it('keeps to the newest counting rule, and tells a table that is not there from a read that failed', async () => {
    held.client = fakeSupabase({ company_story_days: [row('NVDA', '2026-12-18', 40, 1), row('AMD', '2026-12-21', 9, 2)] });
    expect(await readDayCounts(['NVDA', 'AMD'], 120, NOW)).toEqual({ status: 'read', counts: new Map([['NVDA', new Map()], ['AMD', new Map([['2026-12-21', { stories: 9, outlets: 1 }]])]]) });
    held.client = failing({ code: 'PGRST205', message: "Could not find the table 'public.company_story_days' in the schema cache" });
    expect(await readDayCounts(['NVDA'], 120, NOW)).toEqual({ status: 'none' });
    held.client = failing({ code: '57014', message: 'canceling statement due to statement timeout' });
    expect(await readDayCounts(['NVDA'], 120, NOW)).toEqual({ status: 'unread' });
  });
});
