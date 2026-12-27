/** A reader's own check-ins: only today's can be written, only theirs are read, and "nowhere yet" is never "none". */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  configured: true,
  user: 'owner' as string | null,
  signInError: null as { name: string } | null,
  rows: [] as Array<Record<string, unknown>>,
  fail: {} as Record<string, string>,
}));

const same = (a: Row, b: Row) => ['user_id', 'symbol', 'day'].every((key) => a[key] === b[key]);
function table() {
  let action = 'select';
  let payload: Row = {};
  let owner: unknown;
  const run = async () => {
    if (db.fail[action]) return { data: null, error: { code: db.fail[action] } };
    if (action === 'upsert') db.rows = [...db.rows.filter((row) => !same(row, payload)), payload];
    return { data: db.rows.filter((row) => row.user_id === owner), error: null };
  };
  const query = {
    select: () => query,
    upsert: (given: Row) => ((action = 'upsert'), (payload = given), query),
    eq: (_column: string, value: unknown) => ((owner = value), query),
    order: () => query,
    limit: () => query,
    then: (done: (value: unknown) => unknown, failed: (reason: unknown) => unknown) => run().then(done, failed),
  };
  return query;
}

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () =>
    db.configured ? { auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null }, error: db.signInError }) }, from: table } : null,
}));

import { GET, PUT } from '../route';

const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/account/check-ins', { method: 'PUT', body: JSON.stringify(body) }));
const others = { user_id: 'someone-else', symbol: 'NWR', day: '2026-12-24', level: 1, reason: 'not yours' };
const answer = { symbol: 'NWR', level: 4, reason: 'demand' };

beforeEach(() => {
  // 1am on Thu 24 Dec in Sydney, still the 23rd in London.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T14:00:00Z') });
  Object.assign(db, { configured: true, user: 'owner', signInError: null, fail: {}, rows: [{ ...others }] });
});
afterEach(() => void vi.useRealTimers());

describe('check-ins on an account', () => {
  it("keeps one a holding a day, on Sydney's day, and gives back only the reader's own", async () => {
    expect(await (await GET()).json()).toEqual({ ok: true, checkIns: [] });
    expect(await (await put(answer)).json()).toEqual({ ok: true, checkIn: { ...answer, day: '2026-12-24' } });
    await put({ ...answer, level: 2 });
    await put({ symbol: 'OAK', level: 5, reason: '' });
    expect((await (await GET()).json()).checkIns).toEqual([
      { symbol: 'NWR', day: '2026-12-24', level: 2, reason: 'demand' },
      { symbol: 'OAK', day: '2026-12-24', level: 5, reason: '' },
    ]);
    expect(db.rows[0]).toEqual(others);
  });

  it.each([
    ['a day of their own', { ...answer, day: '2026-01-05' }],
    ['someone else', { ...answer, user_id: 'someone-else' }],
    ['no number', { ...answer, level: undefined }],
    ['a number off the scale', { ...answer, level: 6 }],
    ['more than a line', { ...answer, reason: 'a'.repeat(121) }],
    ['what is not a ticker', { ...answer, symbol: '../etc' }],
    ['nothing', null],
  ])('refuses %s', async (_what, body) => {
    expect((await put(body)).status).toBe(400);
    expect(db.rows).toEqual([others]);
  });

  it('says there is nowhere to keep one until the migration is applied, and never "none"', async () => {
    db.fail = { select: 'PGRST205', upsert: '42P01' };
    for (const reply of [await GET(), await put(answer)]) expect(await reply.json()).toEqual({ ok: false, unavailable: true });
    db.configured = false;
    expect(await (await GET()).json()).toEqual({ ok: false, unavailable: true });
  });

  it('tells a failure from "none"', async () => {
    db.fail = { select: '57014', upsert: '42501' };
    for (const reply of [await GET(), await put(answer)]) expect(reply.status).toBe(500);
  });

  it('asks someone signed out to sign in; a sign-in that could not be checked is a failure', async () => {
    db.user = null;
    for (const reply of [await GET(), await put(answer)]) expect(reply.status).toBe(401);
    db.signInError = { name: 'AuthRetryableFetchError' };
    expect((await GET()).status).toBe(500);
  });
});
