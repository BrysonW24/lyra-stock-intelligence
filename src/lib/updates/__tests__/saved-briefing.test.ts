/**
 * The evening briefing in the database (migration 156), for a night the shared store does not answer. On
 * 25 Dec 2026 the briefing job stopped at its first question and the evening had none. Pins that "could
 * not say" is never taken for "none held", that a damaged row is no briefing, and that the evenings held
 * here go back into the store once it answers, each once and without writing over what it holds.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredBriefing } from '@/lib/updates/store';

const store = vi.hoisted(() => ({ held: new Map<string, StoredBriefing>(), saves: [] as string[], refusing: false }));

vi.mock('@/lib/updates/store', () => ({
  listBriefingDates: async () => [...store.held.keys()].sort((a, b) => (a < b ? 1 : -1)),
  saveBriefing: async (briefing: StoredBriefing) => {
    if (store.refusing) throw new Error('upstash 429');
    store.saves.push(briefing.date);
    store.held.set(briefing.date, briefing);
  },
}));

import { PUT_BACK_DAYS, loadBriefingCopies, loadBriefingCopy, putBack, saveBriefingCopy } from '@/lib/updates/saved-briefing';

type Answer = { data?: unknown; error?: { code?: string } | null };
type Row = { briefing_date: string; briefing: unknown; published_at?: string; saved_at?: string };

interface Query {
  eq: (column: keyof Row, value: string) => Query;
  gte: (column: keyof Row, value: string) => Query;
  order: (column: keyof Row, options: { ascending: boolean }) => Query;
  limit: (count: number) => Promise<Answer>;
}

const briefing = (date: string, headline = `Story of ${date}`): StoredBriefing => ({ kind: 'briefing', date, publishedAt: `${date}T09:40:00.000Z`, payload: { date, items: [{ headline }] } });
const row = (date: string): Row => ({ briefing_date: date, briefing: briefing(date) });

/** The one table, shaped as supabase-js answers. `never` is a database that takes the question and does not answer. */
function database(rows: Row[] = [], trouble: 'refuses' | 'never' | 'empty reply' | null = null) {
  const reply = (data: () => unknown): Promise<Answer> => {
    if (trouble === 'never') return new Promise(() => undefined);
    if (trouble === 'empty reply') return Promise.resolve({ data: null, error: null });
    return Promise.resolve(trouble === 'refuses' ? { data: null, error: { code: '42P01' } } : { data: data(), error: null });
  };
  const query = (kept: () => Row[]): Query => ({
    eq: (column, value) => query(() => kept().filter((entry) => entry[column] === value)),
    gte: (column, value) => query(() => kept().filter((entry) => (entry[column] as string) >= value)),
    order: (column, { ascending }) =>
      query(() => [...kept()].sort((a, b) => ((a[column] as string) < (b[column] as string) ? -1 : 1) * (ascending ? 1 : -1))),
    limit: (count) => reply(() => kept().slice(0, count)),
  });
  return {
    rows,
    client: {
      from: () => ({
        select: () => query(() => rows),
        upsert: (next: Row, { onConflict }: { onConflict: keyof Row }) =>
          reply(() => {
            const at = rows.findIndex((entry) => entry[onConflict] === next[onConflict]);
            if (at < 0) rows.push(next);
            else rows[at] = next;
            return null;
          }),
      }),
    },
  };
}

beforeEach(() => {
  store.held.clear();
  store.saves.length = 0;
  store.refusing = false;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a briefing in the database', () => {
  it('is saved whole under its date and read back, and a second save of the date replaces it', async () => {
    const db = database();
    expect(await saveBriefingCopy(briefing('2026-12-29'), db.client)).toBe(true);
    expect(await loadBriefingCopy('2026-12-29', db.client)).toEqual(briefing('2026-12-29'));
    expect(await saveBriefingCopy(briefing('2026-12-29', 'Replaced'), db.client)).toBe(true);
    expect(db.rows).toHaveLength(1);
    expect(await loadBriefingCopy('2026-12-29', db.client)).toEqual(briefing('2026-12-29', 'Replaced'));
  });

  it('is listed newest first, up to the number asked for and no older than the date given', async () => {
    const db = database(['2026-12-25', '2026-12-30', '2026-12-29'].map(row));
    const dates = async (limit: number, since: string | null = null) => ((await loadBriefingCopies(limit, since, db.client)) as StoredBriefing[]).map((entry) => entry.date);
    expect(await dates(7)).toEqual(['2026-12-30', '2026-12-29', '2026-12-25']);
    expect(await dates(2)).toEqual(['2026-12-30', '2026-12-29']);
    expect(await dates(7, '2026-12-29')).toEqual(['2026-12-30', '2026-12-29']);
  });

  it('is none when the database answered and holds none', async () => {
    const db = database();
    expect(await loadBriefingCopy('2026-12-29', db.client)).toBeNull();
    expect(await loadBriefingCopies(7, null, db.client)).toEqual([]);
  });

  it.each([
    ['refuses (the table is not there yet)', database([row('2026-12-29')], 'refuses').client],
    ['does not answer in time', database([row('2026-12-29')], 'never').client],
    ['is not connected', null],
  ])('is unreadable, never "none", and not saved, when the database %s', async (_case, client) => {
    expect(await loadBriefingCopy('2026-12-29', client, 5)).toBe('unreadable');
    expect(await loadBriefingCopies(7, null, client, 5)).toBe('unreadable');
    expect(await saveBriefingCopy(briefing('2026-12-29'), client, 5)).toBe(false);
  });

  it('is unreadable, never "none", when the answer has no list in it (an empty reply from a gateway)', async () => {
    const { client } = database([row('2026-12-29')], 'empty reply');
    expect(await loadBriefingCopy('2026-12-29', client)).toBe('unreadable');
    expect(await loadBriefingCopies(7, null, client)).toBe('unreadable');
  });

  it('is left out when its row is damaged or filed under another date, and the others are kept', async () => {
    const db = database([row('2026-12-30'), { briefing_date: '2026-12-29', briefing: { kind: 'briefing', date: '2026-12-29' } }, { briefing_date: '2026-12-28', briefing: briefing('2026-12-27') }]);
    expect(((await loadBriefingCopies(7, null, db.client)) as StoredBriefing[]).map((entry) => entry.date)).toEqual(['2026-12-30']);
    expect(await loadBriefingCopy('2026-12-29', db.client)).toBeNull();
  });

  it('never has its words in the log', async () => {
    const warned = vi.spyOn(console, 'warn');
    await saveBriefingCopy(briefing('2026-12-29', 'Lumen Foundry'), database([], 'refuses').client);
    await loadBriefingCopy('2026-12-29', database([{ briefing_date: '2026-12-29', briefing: { headline: 'Lumen Foundry' } }]).client);
    expect(warned).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(warned.mock.calls)).not.toContain('Lumen');
  });
});

describe('putBack, once the store answers again', () => {
  const NOW = Date.parse('2027-01-01T09:20:00Z');
  const heldHere = (...dates: string[]) => async () => dates.map((date) => briefing(date));

  it('gives the store the evenings it missed and returns every date it then lists', async () => {
    store.held.set('2026-12-24', briefing('2026-12-24'));
    expect(await putBack(['2026-12-24'], NOW, heldHere('2026-12-30', '2026-12-29'))).toEqual(['2026-12-30', '2026-12-29', '2026-12-24']);
    expect(store.held.get('2026-12-29')).toEqual(briefing('2026-12-29'));
  });

  it('never writes over an evening the store already lists, and writes nothing the second time', async () => {
    store.held.set('2026-12-29', briefing('2026-12-29', "The store's own"));
    const dates = await putBack(['2026-12-29'], NOW, heldHere('2026-12-30', '2026-12-29'));
    expect(store.saves).toEqual(['2026-12-30']);
    expect(store.held.get('2026-12-29')).toEqual(briefing('2026-12-29', "The store's own"));
    await putBack(dates, NOW, heldHere('2026-12-30', '2026-12-29'));
    expect(store.saves).toEqual(['2026-12-30']);
  });

  it('changes nothing when the database holds none or could not say', async () => {
    expect(await putBack(['2026-12-24'], NOW, heldHere())).toEqual(['2026-12-24']);
    expect(await putBack(['2026-12-24'], NOW, async () => 'unreadable')).toEqual(['2026-12-24']);
    expect(store.saves).toEqual([]);
  });

  it('asks only for the last month, so an old evening is never brought back', async () => {
    const asked = vi.fn(async () => [] as StoredBriefing[]);
    await putBack([], NOW, asked);
    expect(asked).toHaveBeenCalledWith(PUT_BACK_DAYS + 1, '2026-12-01');
  });

  it('is an error the caller sees when the store stops answering again part way', async () => {
    store.refusing = true;
    await expect(putBack([], NOW, heldHere('2026-12-30'))).rejects.toThrow('upstash 429');
  });
});
