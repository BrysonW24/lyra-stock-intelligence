/** What a practice account starts with: the amounts allowed, and that it is fixed from the first pretend trade or order. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  user: 'reader-a' as string | null,
  signInError: null as { name: string; status?: number } | null,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  /** A failure by "table.action". `code` left out: the answer was lost and not refused. */
  fail: {} as Record<string, { code?: string }>,
}));

function table(name: string) {
  const tests: Array<(row: Row) => boolean> = [];
  let action = 'select';
  let given: Row = {};
  let one = false;
  const run = async () => {
    const failure = db.fail[`${name}.${action}`];
    if (failure) return { data: null, error: failure };
    const rows = (db.tables[name] ??= []);
    if (action === 'insert') rows.push(given);
    const found = action === 'insert' ? [given] : rows.filter((row) => tests.every((test) => test(row)));
    if (action === 'update') for (const row of found) Object.assign(row, given);
    return { data: one ? (found[0] ?? null) : found, error: null };
  };
  const query = {
    select: () => query,
    insert: ([row]: Row[]) => ((action = 'insert'), (given = { id: 'new', ...row }), query),
    update: (row: Row) => ((action = 'update'), (given = row), query),
    eq: (column: string, value: unknown) => (tests.push((row) => row[column] === value), query),
    order: () => query,
    limit: () => query,
    maybeSingle: () => ((one = true), query),
    single: () => ((one = true), query),
    then: (done: (value: unknown) => unknown, failed: (reason: unknown) => unknown) => run().then(done, failed),
  };
  return query;
}

vi.mock('@/lib/supabase/server', () => ({
  getSessionUser: async () => (db.user ? { id: db.user } : null),
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null }, error: db.signInError }) }, from: table }),
}));

import { NextRequest } from 'next/server';
import { PATCH, POST } from '@/app/api/trading/paper-account/route';
import { openingAllowed, readOpening } from '../opening-amount';
import { OPEN_TICKET } from '../placed-buy';

let visit = 0;
const start = async (body: unknown) => {
  const response = await PATCH(new NextRequest('http://localhost/api/trading/paper-account', { method: 'PATCH', body: JSON.stringify(body), headers: { 'x-forwarded-for': `203.0.113.${(visit += 1)}` } }));
  return { status: response.status, ...((await response.json()) as { ok: boolean; reason?: string }) };
};
const mine = () => db.tables.paper_accounts!.find((row) => row.user_id === 'reader-a')!;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://accounts.example');
  db.user = 'reader-a';
  db.signInError = null;
  db.fail = {};
  db.tables = {
    paper_accounts: [
      { id: 'mine', user_id: 'reader-a', starting_cash: 5000, current_cash: 5000, currency: 'USD' },
      { id: 'theirs', user_id: 'reader-b', starting_cash: 5000, current_cash: 5000, currency: 'USD' },
    ],
  };
});
afterEach(() => vi.unstubAllEnvs());

describe('the amounts allowed', () => {
  it('are whole, from the smallest pretend trade up', () => {
    expect([499, 500, 8000, 10_000_000, 10_000_001, 8000.5].map((amount) => openingAllowed(amount, 'USD'))).toEqual([false, true, true, true, false, false]);
    expect([49_999, 50_000].map((amount) => openingAllowed(amount, 'JPY'))).toEqual([false, true]);
  });

  it('are read as a person types them, and nothing else is guessed at', () => {
    expect(['8,000', ' 8 000 ', '8000'].map((text) => readOpening(text, 'AUD'))).toEqual([8000, 8000, 8000]);
    expect(['', '8000.50', '-8000', '8k', '1e4', '0'].map((text) => readOpening(text, 'AUD'))).toEqual([null, null, null, null, null, null]);
  });
});

describe('changing what the account starts with', () => {
  it("changes the reader's own account and nobody else's, and is safe to send twice", async () => {
    expect(await start({ startWith: 8000 })).toEqual({ status: 200, ok: true });
    expect(await start({ startWith: 8000 })).toEqual({ status: 200, ok: true });
    expect(mine()).toMatchObject({ starting_cash: 8000, current_cash: 8000, currency: 'USD' });
    expect(db.tables.paper_accounts![1]).toMatchObject({ starting_cash: 5000 });
  });

  it('is its own request: one that reads the account changes nothing, whatever it carries', async () => {
    const read = await POST(new NextRequest('http://localhost/api/trading/paper-account', { method: 'POST', body: JSON.stringify({ startWith: 8000 }) }));
    expect(await read.json()).not.toMatchObject({ ok: true });
    expect(mine()).toMatchObject({ starting_cash: 5000, current_cash: 5000 });
  });

  it.each<[string, string, Row]>([
    ['a pretend trade, open or closed', 'paper_trades', { id: 't', paper_account_id: 'mine' }],
    ['a share held', 'paper_positions', { paper_account_id: 'mine', quantity: 3 }],
    ['a waiting order', 'paper_orders', { id: 'o', paper_account_id: 'mine', order_type: 'limit', status: 'open', quantity: 1, limit_price: 10 }],
    ['an order that ended with nothing bought', 'paper_orders', { id: 'o', paper_account_id: 'mine', order_type: 'limit', status: 'ended' }],
    ['an order the reader cancelled', 'paper_orders', { id: 'o', paper_account_id: 'mine', order_type: 'limit', status: 'cancelled' }],
    ['a buy that waits for the open', 'paper_orders', { id: 'o', paper_account_id: 'mine', order_type: 'market', reason_code: OPEN_TICKET, status: 'open', quantity: 1 }],
    ['a buy that waited for the open and was never made', 'paper_orders', { id: 'o', paper_account_id: 'mine', order_type: 'market', reason_code: OPEN_TICKET, status: 'cancelled', quantity: 1 }],
  ])('is refused once there is %s', async (_what, name, row) => {
    db.tables[name] = [row];
    expect(await start({ startWith: 8000 })).toEqual({ status: 409, ok: false, reason: 'Your practice account has had a pretend trade or order, so what you start with stays as it is.' });
    expect(mine()).toMatchObject({ starting_cash: 5000 });
  });

  it('is still open beside a record of a market buy that no trade was kept for', async () => {
    db.tables.paper_orders = [{ id: 'o', paper_account_id: 'mine', order_type: 'market', reason_code: null, status: 'open' }];
    expect(await start({ startWith: 8000 })).toEqual({ status: 200, ok: true });
  });

  it.each(['paper_trades', 'paper_positions', 'paper_orders'])('changes nothing when %s could not be read', async (name) => {
    db.fail[`${name}.select`] = { code: '57014' };
    expect(await start({ startWith: 8000 })).toMatchObject({ status: 503, reason: 'Nothing was changed because Lyra could not read your practice account, so try again.' });
    expect(mine()).toMatchObject({ starting_cash: 5000 });
  });

  it('says nothing was changed only when the save was refused, and not when its answer was lost', async () => {
    db.fail['paper_accounts.update'] = { code: '42501' };
    expect(await start({ startWith: 8000 })).toMatchObject({ status: 503, reason: 'Nothing was changed because Lyra could not save the amount, so try again.' });
    db.fail['paper_accounts.update'] = {};
    expect(await start({ startWith: 8000 })).toMatchObject({ status: 503, reason: 'Lyra cannot tell if the amount was saved, so check it on your practice account before you try again.' });
  });

  it.each([{ startWith: 499 }, { startWith: 10_000_001 }, { startWith: 80.5 }, { startWith: '8000' }, { startWith: 8000, currency: 'AUD' }, {}])('refuses %j', async (body) => {
    expect((await start(body)).status).toBe(400);
    expect(mine()).toMatchObject({ starting_cash: 5000 });
  });

  it('asks a visitor to sign in, and changes nothing when the sign-in could not be checked', async () => {
    db.user = null;
    expect(await start({ startWith: 8000 })).toMatchObject({ status: 401 });
    db.signInError = { name: 'AuthUnknownError' };
    expect(await start({ startWith: 8000 })).toMatchObject({ status: 503 });
    expect(mine()).toMatchObject({ starting_cash: 5000 });
  });
});
