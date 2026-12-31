/** The reader's own reasons and reviews: read and kept for the signed-in person alone, and never changed. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRateLimits } from '@/lib/ratelimit';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  user: null as { id: string } | null,
  signInError: null as { name: string } | null,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  errors: {} as Record<string, { code: string; message: string } | undefined>,
  inserted: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user }, error: db.signInError }) },
    from: (table: string) => {
      let held = db.tables[table] ?? [];
      const answer = (rows: Row[]) => (db.errors[table] ? { data: null, error: db.errors[table] } : { data: rows, error: null });
      const query = {
        select: () => query,
        order: () => query,
        eq: (column: string, value: unknown) => ((held = held.filter((each) => each[column] === value)), query),
        limit: async (n: number) => answer(held.slice(0, n)),
        range: async (from: number, to: number) => answer(held.slice(from, to + 1)),
        insert: async (row: Row) => {
          if (db.errors[table]) return { error: db.errors[table] };
          if (held.some((each) => each.paper_trade_id === row.paper_trade_id)) return { error: { code: '23505', message: 'duplicate' } };
          db.inserted.push({ table, row });
          return { error: null };
        },
      };
      return query;
    },
  }),
}));

import { GET, POST } from '../route';

const MINE = '3f6f2a51-6a0e-4a4f-9f6d-0d1c6c1f0a01';
const THEIRS = '3f6f2a51-6a0e-4a4f-9f6d-0d1c6c1f0a02';
const post = (body: unknown) => POST(new Request('http://localhost/api/trading/pretend-trades/notes', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const reasonRow = (user_id: string, paper_trade_id: string) => ({ user_id, paper_trade_id, why: 'Busy', wrong_if: 'own', wrong_words: 'Sales fall', look_again_days: 60, written_at: '2026-09-28T15:00:00Z' });

beforeEach(() => {
  resetRateLimits();
  Object.assign(db, {
    user: { id: 'reader-a' }, signInError: null, errors: {}, inserted: [],
    tables: {
      paper_trades: [{ id: MINE, user_id: 'reader-a', source_order_id: 'order-a' }, { id: THEIRS, user_id: 'reader-b', source_order_id: 'order-b' }],
      paper_trade_reasons: [], paper_trade_reviews: [],
    },
  });
});

describe('reading them', () => {
  it("answers with the signed-in person's own and nobody else's, never saved in between", async () => {
    db.tables.paper_trade_reasons = [reasonRow('reader-a', MINE), reasonRow('reader-b', THEIRS)];
    db.tables.paper_trade_reviews = [{ user_id: 'reader-a', paper_trade_id: MINE, would_change: 'luck', note: null, reviewed_at: '2026-12-23T00:00:00Z' }];
    const response = await GET();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      state: 'ready',
      reasons: { [MINE]: { why: 'Busy', wrongIf: 'own', wrongWords: 'Sales fall', lookAgainDays: 60, writtenAt: '2026-09-28T15:00:00Z' } },
      reviews: { [MINE]: { change: 'luck', note: null, reviewedAt: '2026-12-23T00:00:00Z' } },
    });
  });

  it('says none are kept here before the tables are there, and a failed read is a failed read', async () => {
    db.errors.paper_trade_reasons = { code: 'PGRST205', message: 'no table' };
    expect(await (await GET()).json()).toEqual({ state: 'off' });
    db.errors.paper_trade_reasons = { code: '57014', message: 'timeout' };
    const failed = await GET();
    expect([failed.status, await failed.json()]).toEqual([503, { state: 'failed' }]);
  });

  it('tells a visitor from a sign-in that could not be checked', async () => {
    db.user = null;
    expect(await (await GET()).json()).toEqual({ state: 'signed_out' });
    db.signInError = { name: 'AuthRetryableFetchError' };
    expect((await GET()).status).toBe(503);
  });
});

describe('keeping a reason', () => {
  const ask = (orderId: string, reason: unknown = { why: ' Busy ', wrongIf: 'fund', lookAgainDays: 20 }) => post({ action: 'reason', orderId, reason });

  it("keeps it with the reader's own trade, found by its order, and sends no time", async () => {
    expect(await (await ask('order-a')).json()).toEqual({ ok: true });
    expect(db.inserted).toEqual([{ table: 'paper_trade_reasons', row: { paper_trade_id: MINE, user_id: 'reader-a', why: 'Busy', wrong_if: 'fund', wrong_words: null, look_again_days: 20 } }]);
  });

  it("finds no trade by another person's order", async () => {
    expect((await ask('order-b')).status).toBe(404);
    expect(db.inserted).toEqual([]);
  });

  it('answers a second save with the first, which stands', async () => {
    db.tables.paper_trade_reasons = [reasonRow('reader-a', MINE)];
    expect(await (await ask('order-a', { why: 'Other words' })).json()).toEqual({ ok: true, kept: { why: 'Busy', wrongIf: 'own', wrongWords: 'Sales fall', lookAgainDays: 60, writtenAt: '2026-09-28T15:00:00Z' } });
    expect(db.inserted).toEqual([]);
  });

  it('refuses an empty reason, words with no choice, a day Lyra does not check and anything extra', async () => {
    for (const bad of [{}, { wrongWords: 'x' }, { wrongIf: 'own' }, { lookAgainDays: 30 }, { why: 'x', userId: 'reader-b' }]) expect((await ask('order-a', bad)).status).toBe(400);
    for (const bad of ['not json', { action: 'delete', tradeId: MINE }]) expect((await post(bad)).status).toBe(400);
    expect((await post('x'.repeat(8_001))).status).toBe(413);
    expect(db.inserted).toEqual([]);
  });

  it('never says it was kept when it was not', async () => {
    db.errors.paper_trade_reasons = { code: '42501', message: 'refused' };
    const response = await ask('order-a');
    expect([response.status, await response.json()]).toEqual([503, { ok: false }]);
  });

  it('asks a visitor to sign in', async () => {
    db.user = null;
    const response = await ask('order-a');
    expect([response.status, await response.json()]).toEqual([401, { ok: false, signIn: true }]);
  });
});

describe('keeping a review', () => {
  it("keeps it with the reader's own trade, and not with another's", async () => {
    expect((await post({ action: 'review', tradeId: MINE, review: { change: 'too_soon', note: 'Wait.' } })).status).toBe(200);
    expect(db.inserted).toEqual([{ table: 'paper_trade_reviews', row: { paper_trade_id: MINE, user_id: 'reader-a', would_change: 'too_soon', note: 'Wait.' } }]);
    expect((await post({ action: 'review', tradeId: THEIRS, review: { change: 'luck' } })).status).toBe(404);
    expect((await post({ action: 'review', tradeId: MINE, review: { change: 'everything' } })).status).toBe(400);
    expect(db.inserted).toHaveLength(1);
  });

  it('answers a second review with the first, which stands', async () => {
    db.tables.paper_trade_reviews = [{ user_id: 'reader-a', paper_trade_id: MINE, would_change: 'luck', note: null, reviewed_at: '2026-12-23T00:00:00Z' }];
    expect(await (await post({ action: 'review', tradeId: MINE, review: { change: 'crowd' } })).json()).toEqual({ ok: true, kept: { change: 'luck', note: null, reviewedAt: '2026-12-23T00:00:00Z' } });
    expect(db.inserted).toEqual([]);
  });

  it('takes twenty saves a minute from one person', async () => {
    for (let i = 0; i < 20; i += 1) await post({ action: 'review', tradeId: MINE, review: { change: 'luck' } });
    expect((await post({ action: 'review', tradeId: MINE, review: { change: 'luck' } })).status).toBe(429);
  });
});
