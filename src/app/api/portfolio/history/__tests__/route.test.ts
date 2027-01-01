/** Reading the kept history: a person's own rows only, all of them or none, and never the database's own words. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  user: { id: 'me' } as { id: string } | null,
  configured: true,
  fails: '' as string,
  read: [] as string[],
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => (db.configured ? {
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from: (table: string) => {
      const tests: ((row: Row) => boolean)[] = [];
      let by = '';
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => (tests.push((row) => row[column] === value), query),
        order: (column: string) => ((by = column), query),
        range: async (from: number, to: number) => {
          db.read.push(table);
          if (db.fails === table) return { data: null, error: { message: 'relation holds 16 shares of NVDA' } };
          const rows = (db.tables[table] ?? []).filter((row) => tests.every((test) => test(row)));
          // Unsorted rows would come back in any order, so a page could hold one twice and miss another.
          if (!by) throw new Error('read in no order');
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
      return query;
    },
  } : null),
}));

import { GET } from '@/app/api/portfolio/history/route';

const NVDA = { symbol: 'NVDA', quantity: 10, average_buy_price: 130, brokerage_fee: 5, purchase_date: '2027-01-11', currency: 'USD', is_active: true };
const added = (id: number, over: Row = {}) => ({ id, user_id: 'me', position_id: `lot-${id}`, what: 'added', before: null, after: NVDA, changed_at: '2027-01-11T22:00:00Z', ...over });

beforeEach(() => {
  db.tables = {
    holding_changes: [added(1), added(2, { user_id: 'someone-else' })],
    portfolio_positions: [
      { id: 'lot-1', user_id: 'me', symbol: 'NVDA', quantity: '10', is_active: true },
      { id: 'gone', user_id: 'me', symbol: 'AMD', quantity: 3, is_active: false },
      { id: 'theirs', user_id: 'someone-else', symbol: 'MSFT', quantity: 4, is_active: true },
    ],
  };
  db.user = { id: 'me' };
  db.configured = true;
  db.fails = '';
  db.read = [];
});

describe('GET /api/portfolio/history', () => {
  it('answers with the reader’s own changes and what they hold now, and nobody else’s', async () => {
    const response = await GET();
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.changes.map(({ id }: { id: number }) => id)).toEqual([1]);
    expect(body.held).toEqual([{ lot: 'lot-1', symbol: 'NVDA', shares: 10 }]);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('reads past the thousand rows the database sends at a time', async () => {
    db.tables.holding_changes = Array.from({ length: 1_203 }, (_, at) => added(at + 1));
    expect((await (await GET()).json()).changes).toHaveLength(1_203);
  });

  it.each(['holding_changes', 'portfolio_positions'])('answers that it did not load when %s cannot be read, without the database’s words', async (table) => {
    db.fails = table;
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
  });

  it('never passes over a row it cannot read', async () => {
    db.tables.holding_changes!.push(added(3, { what: 'something new' }));
    expect((await GET()).status).toBe(503);
  });

  it('asks the database for nothing when nobody is signed in, or when there is no account to have', async () => {
    db.user = null;
    expect((await GET()).status).toBe(401);
    db.configured = false;
    expect(await (await GET()).json()).toEqual({ ok: false, demo: true });
    expect(db.read).toEqual([]);
  });
});
