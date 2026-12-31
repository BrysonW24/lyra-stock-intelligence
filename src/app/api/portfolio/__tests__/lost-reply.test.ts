/** A save whose reply is lost: it is looked for and never sent twice, and the reader is never told a guess. */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type Answer = { data: unknown; error: { code: string; message: string } | null };
type Test = (row: Row) => boolean;
interface Look { eq(column: string, value: unknown): Look; maybeSingle(): Promise<Answer> }
interface Removal extends PromiseLike<Answer> { eq(column: string, value: unknown): Removal }
const db = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  inserts: 0,
  /** Whether the write reached the database, and what came back: an error, or a thrown failure. */
  arrives: true,
  reply: 'ok' as 'ok' | 'throws' | { code: string; message: string },
  /** The look afterwards fails too. */
  blind: false,
}));

vi.mock('@/lib/supabase/ticker', () => ({ ensureTickerExists: async (symbol: string) => ({ ok: true, symbol }) }));
vi.mock('@/lib/supabase/server', () => {
  const answer = async (data: unknown): Promise<Answer> => {
    if (db.reply === 'throws') throw new TypeError('fetch failed');
    return db.reply === 'ok' ? { data, error: null } : { data: null, error: db.reply };
  };
  const look = (tests: Test[] = []): Look => ({
    eq: (column: string, value: unknown) => look([...tests, (row) => row[column] === value]),
    maybeSingle: async (): Promise<Answer> => {
      if (db.blind) throw new TypeError('fetch failed');
      return { data: db.rows.find((row) => tests.every((test) => test(row))) ?? null, error: null };
    },
  });
  const removal = (patch: Row, tests: Test[] = []): Removal => ({
    eq: (column, value) => removal(patch, [...tests, (row) => row[column] === value]),
    then: (done, fail) => {
      if (db.arrives) for (const row of db.rows) if (tests.every((test) => test(row))) Object.assign(row, patch);
      return answer(null).then(done, fail);
    },
  });
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) },
      rpc: async (_name: string, { p_holdings }: { p_holdings: Row[] }) => {
        if (db.arrives) db.rows.push(...p_holdings);
        return answer({ added: p_holdings.map(({ symbol }) => symbol), already_held: [], inserted: p_holdings.length });
      },
      from: () => ({
        insert: ([row]: Row[]) => ({
          select: () => ({
            single: async () => {
              db.inserts += 1;
              if (db.rows.some(({ id }) => id === row.id)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              if (db.arrives) db.rows.push(row);
              return answer(row);
            },
          }),
        }),
        select: () => look(),
        update: (patch: Row) => removal(patch),
      }),
    }),
  };
});

import { DELETE, POST, PUT } from '@/app/api/portfolio/route';

const request = (method: string, body: unknown) => new NextRequest('http://localhost/api/portfolio', { method, body: JSON.stringify(body) });
const add = async (more: Row = {}) => {
  const response = await POST(request('POST', { symbol: 'ZZA', quantity: 4, averageBuyPrice: 25, ...more }));
  return { status: response.status, body: await response.json() };
};
const lost: Array<[typeof db.reply]> = [['throws'], [{ code: '', message: 'TypeError: fetch failed' }], [{ code: 'UND_ERR_SOCKET', message: 'other side closed' }]];

beforeEach(() => {
  Object.assign(db, { rows: [], inserts: 0, arrives: true, reply: 'ok', blind: false });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('adding a holding', () => {
  it.each(lost)('is called saved when the reply is lost (%j) and the holding is there', async (reply) => {
    db.reply = reply;
    const { status, body } = await add();
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, data: { symbol: 'ZZA', quantity: 4 } });
    expect(db.inserts).toBe(1);
    expect(db.rows).toHaveLength(1);
  });

  it.each([[{ arrives: false }], [{ blind: true }]])('says it could not be confirmed when it is not there, or cannot be looked for (%j)', async (state) => {
    Object.assign(db, state, { reply: 'throws' });
    const { body } = await add();
    expect(body).toEqual({ ok: false, unsure: true, error: 'Lyra could not confirm ZZA was saved, so check your portfolio before you try again.' });
    expect(db.inserts).toBe(1);
  });

  it('finds this very holding, not another of the same share', async () => {
    db.rows = [{ id: 'older', user_id: 'reader', symbol: 'ZZA', quantity: 4, average_buy_price: 25 }];
    Object.assign(db, { arrives: false, reply: 'throws' });
    expect((await add()).body).toMatchObject({ ok: false, unsure: true });
  });

  it('a refusal is a refusal: nothing is looked for and nothing is unsure', async () => {
    Object.assign(db, { arrives: false, reply: { code: '57014', message: 'canceling statement due to statement timeout' } });
    const { status, body } = await add();
    expect(status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.unsure).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('statement');
  });
});

describe('the same try sent again, because the screen never got its answer', () => {
  const id = '6f0c2c1e-3b1a-4c55-9a3e-0d5b8f1f7a10';

  it.each([[25], [null]])('is told as saved, and is there once (price %j)', async (averageBuyPrice) => {
    await add({ id, averageBuyPrice });
    expect((await add({ id, averageBuyPrice })).body).toMatchObject({ ok: true, data: { id, quantity: 4 } });
    expect(db.rows).toHaveLength(1);
  });

  it.each([[{ quantity: 9 }], [{ purchaseDate: '2026-11-02' }]])('is not told as saved when what was typed has changed since (%j)', async (change) => {
    await add({ id });
    expect((await add({ id, ...change })).body).toEqual({ ok: false, error: 'Lyra already saved ZZA from your earlier try, so change it in your portfolio.' });
    expect(db.rows).toMatchObject([{ quantity: 4 }]);
  });

  it('is not told as saved when it has been removed since', async () => {
    await add({ id });
    db.rows[0]!.is_active = false;
    expect((await add({ id })).body.ok).toBe(false);
  });

  it('is a holding of its own when it comes with no id, or one that is not an id', async () => {
    await add({ id: 'one' });
    await add({ id: 'one' });
    await add();
    expect(new Set(db.rows.map((row) => row.id)).size).toBe(3);
    expect(db.rows.some((row) => row.id === 'one')).toBe(false);
  });
});

describe('setup and removing', () => {
  it.each(lost)('setup’s save says to check when its reply is lost (%j)', async (reply) => {
    db.reply = reply;
    const body = await (await PUT(request('PUT', { holdings: [{ symbol: 'ZZA', quantity: 4, averageBuyPrice: 25 }] }))).json();
    expect(body).toEqual({ ok: false, unsure: true, error: 'Lyra could not confirm the save, so check your portfolio before trying again.' });
  });

  it.each(lost)('removing says to check when its reply is lost (%j), and a second try is safe', async (reply) => {
    db.rows = [{ id: 'one', user_id: 'reader', symbol: 'ZZA', is_active: true }, { id: 'two', user_id: 'reader', symbol: 'ZZB', is_active: true }];
    db.reply = reply;
    const remove = async () => (await DELETE(request('DELETE', { id: 'one' }))).json();
    expect(await remove()).toEqual({ ok: false, unsure: true, error: 'Lyra could not confirm this holding was removed, so check your portfolio.' });
    db.reply = 'ok';
    expect(await remove()).toMatchObject({ ok: true });
    expect(db.rows.map(({ is_active }) => is_active)).toEqual([false, true]);
  });
});
