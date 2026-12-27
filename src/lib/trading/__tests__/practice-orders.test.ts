/**
 * An order that waits in the practice account, a limit buy or a sale, from the ticket to the trade it makes, and a pretend
 * short from its ticket to the day it closes: through their own address and the account's, over a small database held in memory. Prices, splits and the clock are the test's own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { AiCreds } from '@/lib/ai/run-agent';
import type { DayBar } from '@/lib/market/day-bars';

type Row = Record<string, unknown>;
type Split = { date: string; factor: number; label: string };
const db = vi.hoisted(() => ({
  user: null as string | null,
  signInError: null as { name: string } | null,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  /** Refusals by "table.action", used once each. `lost`: the write lands and only its answer is lost. `after`: this many are answered first. */
  fail: {} as Record<string, { code: string; lost?: boolean; after?: number }>,
  /** Runs once, just before a row of this table is changed. */
  before: null as null | { table: string; run: () => void },
  /** The save step answers with this error in place of saving. */
  saveFails: null as string | null,
  /** The save lands and its answer is lost. */
  saveLost: false,
  /** The database has no `side` on a trade yet, as before migration 163. */
  noSide: false,
  nextId: 1,
}));
const market = vi.hoisted(() => ({
  price: 190, scanned: '', days: {} as Record<string, Array<{ date: string; close: number; range: { open: number; high: number; low: number } | null; sharesTraded: number | null }>>,
  status: 'read' as 'read' | 'none' | 'unread', lastDayFinished: true, splits: [] as Array<{ date: string; factor: number; label: string }> | null, /** What an earlier read kept: the answer unless the splits are asked for as they are this moment. */ kept: null as Array<{ date: string; factor: number; label: string }> | null, asked: 0, never: false, /** Australian dollars for one US dollar. */ usd: 1.5,
}));

const rowsOf = (name: string) => (db.tables[name] ??= []);
const add = (name: string, row: Row): Row => {
  const kept = { id: `row-${db.nextId++}`, updated_at: new Date().toISOString(), ...(name === 'paper_orders' ? { filled_at: null } : {}), ...row };
  rowsOf(name).push(kept);
  return kept;
};

function table(name: string) {
  const tests: Array<(row: Row) => boolean> = [];
  let action = 'select';
  let payload: Row[] = [];
  let one = false;
  const sorts: Array<{ column: string; up: boolean }> = [];
  let most = Infinity;
  let columns = '';
  const run = async () => {
    if (db.noSide && name === 'paper_trades' && columns.includes('side')) return { data: null, error: { code: '42703' } };
    const due = db.fail[`${name}.${action}`];
    const failure = due?.after ? undefined : due;
    if (due?.after) due.after -= 1;
    else delete db.fail[`${name}.${action}`];
    if (failure && !failure.lost) return { data: null, error: { code: failure.code } };
    if (action === 'update' && db.before?.table === name) {
      const { run: first } = db.before;
      db.before = null;
      first();
    }
    let result = rowsOf(name).filter((row) => tests.every((test) => test(row)));
    // The last order asked for is the least of them, so it is sorted first and the ones before it on top.
    for (const { column, up } of [...sorts].reverse()) result = [...result].sort((a, b) => String(a[column] ?? '').localeCompare(String(b[column] ?? '')) * (up ? 1 : -1));
    result = result.slice(0, most);
    if (action === 'insert') {
      if (payload.some((row) => row.id !== undefined && rowsOf(name).some((held) => held.id === row.id))) return { data: null, error: { code: '23505' } };
      result = payload.map((row) => add(name, row));
    }
    if (action === 'update') for (const row of result) Object.assign(row, payload[0]);
    if (action === 'delete') db.tables[name] = rowsOf(name).filter((row) => !result.includes(row));
    if (failure) return { data: null, error: { code: failure.code } };
    return { data: one ? (result[0] ?? null) : result.map((row) => ({ ...row, price_day: (row.signal_snapshot as { priceDay?: string } | undefined)?.priceDay ?? null })), error: null };
  };
  const query = {
    select: (given = '') => ((columns = given), query),
    insert: (given: Row | Row[]) => ((action = 'insert'), (payload = [given].flat()), query),
    upsert: (given: Row | Row[]) => ((action = 'insert'), (payload = [given].flat()), query),
    update: (given: Row) => ((action = 'update'), (payload = [given]), query),
    delete: () => ((action = 'delete'), query),
    eq: (column: string, value: unknown) => (tests.push((row) => row[column] === value), query),
    is: (column: string, value: unknown) => (tests.push((row) => (row[column] ?? null) === value), query),
    in: (column: string, values: unknown[]) => (tests.push((row) => values.includes(row[column])), query),
    gte: (column: string, value: string) => (tests.push((row) => String(row[column]) >= value), query),
    not: (column: string, _is: string, value: null) => (tests.push((row) => (row[column] ?? null) !== value), query),
    order: (column: string, given?: { ascending?: boolean }) => (sorts.push({ column, up: given?.ascending ?? true }), query),
    limit: (count: number) => ((most = count), query),
    maybeSingle: () => ((one = true), query),
    single: () => ((one = true), query),
    then: (done: (value: unknown) => unknown, failed: (reason: unknown) => unknown) => run().then(done, failed),
  };
  return query;
}

/** What save_paper_fill does (migration 134): one trade for an order's id, its position, and a market line beside it. */
async function savePaperFill(args: Row) {
  if (db.saveFails) return { data: null, error: { code: db.saveFails } };
  const held = rowsOf('paper_trades').find((row) => row.source_order_id === args.p_order_id && row.user_id === db.user);
  if (held) return { data: [{ saved_trade_id: held.id, already_saved: true }], error: null };
  const now = new Date().toISOString();
  const trade = add('paper_trades', {
    user_id: db.user, paper_account_id: args.p_account_id, symbol: args.p_symbol, entry_time: now, entry_price: args.p_fill_price, quantity: args.p_quantity, fees: args.p_fee, slippage: args.p_slippage,
    signal_snapshot: args.p_signal, risk_snapshot: args.p_risk, thesis_snapshot: null, source_order_id: args.p_order_id, exit_time: null, exit_price: null, realised_pnl: null,
  });
  const position = rowsOf('paper_positions').find((row) => row.symbol === args.p_symbol);
  if (position) {
    const quantity = Number(position.quantity) + Number(args.p_quantity);
    Object.assign(position, { average_price: (Number(position.average_price) * Number(position.quantity) + Number(args.p_fill_price) * Number(args.p_quantity)) / quantity, quantity });
  } else add('paper_positions', { user_id: db.user, paper_account_id: args.p_account_id, symbol: args.p_symbol, quantity: args.p_quantity, average_price: args.p_fill_price, opened_at: now, updated_at: now });
  add('paper_orders', { user_id: db.user, paper_account_id: args.p_account_id, symbol: args.p_symbol, side: 'buy', order_type: 'market', quantity: args.p_quantity, status: 'filled', reason_code: args.p_reason_code, filled_at: now });
  add('paper_trade_ideas', { paper_trade_id: trade.id, user_id: db.user, symbol: args.p_symbol });
  if (db.saveLost) return { data: null, error: { code: '' } };
  return { data: [{ saved_trade_id: trade.id, already_saved: false }], error: null };
}

vi.mock('@/lib/supabase/server', () => ({
  getSessionUser: async () => (db.user ? { id: db.user } : null),
  createSupabaseServiceClient: () => ({ from: table }),
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null }, error: db.signInError }) },
    from: table,
    rpc: (_name: string, args: Row) => savePaperFill(args),
  }),
}));
vi.mock('@/lib/data', () => ({
  getDashboardData: async (history?: { receive: (series: unknown) => void }) => {
    history?.receive({ currency: 'USD', points: [{ date: '2026-06-01', value: 150 }, { date: '2026-10-09', value: 171 }, { date: '2026-12-07', value: 188 }, { date: '2026-12-08', value: 190 }] });
    const row = { ...demoDashboardData.signals.find((signal) => signal.close > 0)!, companyName: 'Apple', close: market.price, priceChange1d: 0.8, lastUpdated: market.scanned };
    return { ...demoDashboardData, signals: ['AAPL', 'MSFT', 'BHP.AX'].map((symbol) => ({ ...row, symbol })) };
  },
}));
vi.mock('@/lib/market/day-bars', async (original) => ({
  ...(await original<object>()),
  readDayBars: (symbol: string) => {
    market.asked += 1;
    if (market.never) return new Promise(() => {});
    return Promise.resolve(market.status === 'read' ? { status: 'read', days: market.days[symbol] ?? [], lastDayFinished: market.lastDayFinished, currency: 'USD', firstTraded: null, from: '', daysWithoutRange: 0 } : { status: market.status });
  },
}));
vi.mock('@/lib/market/corporate-actions', async (original) => ({ ...(await original<object>()), readActions: async (_symbol: string, now: number, _fetch: unknown, from: number) => {
    const splits = market.kept && from < now ? market.kept : market.splits;
    return splits && { splits, dividends: [], closes: {} };
  } }));
vi.mock('@/lib/fx', async (original) => ({ ...(await original<typeof import('@/lib/fx')>()), fxRate: async (from: string, to: string) => ({ rate: from === 'USD' ? market.usd : 0.65, from, to, session: '2026-12-08' }) }));
vi.mock('@/lib/cache', async (original) => ({ ...(await original<typeof import('@/lib/cache')>()), cached: (_key: string, _seconds: number, read: () => unknown) => read() }));
vi.mock('@/lib/world/fetch', async (original) => ({ ...(await original<object>()), fetchDailyBars: async () => ({ closes: [], times: [], timezone: 'America/New_York', period: null }) }));

import { NextRequest } from 'next/server';
import { GET as readAccount } from '@/app/api/trading/paper-account/route';
import { POST } from '@/app/api/trading/practice-orders/route';
import type { PaperAccountSummary } from '../paper-account-store';
import { runPaperBotCommand } from '../paper-bot-commands';
import { settlePracticeOrders, type PracticeLimitOffer, type PracticeOrderView, type PracticeSaleView } from '../practice-orders';
import { biggestOvernightFall, type PracticeSaleOffer, type SoldNow } from '../practice-sales';
import type { PracticeShortOffer, PracticeShortView, StartAgainOffer } from '../practice-shorts';
import { setAsideFor } from '../waiting-orders';

const ID = '5e0a4e0a-1111-4222-8333-444455556666';
const other = (n: number) => `5e0a4e0a-1111-4222-8333-4444555566${String(n).padStart(2, '0')}`;
/** Tuesday 8 December, an hour after New York closed. The first day that can buy is Wednesday the 9th, the last is Monday 8 March. */
const PLACED = '2026-12-08T22:00:00Z';
const at = (when: string) => vi.setSystemTime(new Date(when));
const day = (date: string, open: number, high: number, low: number, close = open): DayBar => ({ date, close, range: { open, high, low }, sharesTraded: 1 });
const TUESDAY = day('2026-12-08', 189, 191, 187, 190);
const WEDNESDAY = day('2026-12-09', 188, 190, 185, 186);
const THURSDAY = day('2026-12-10', 184, 186, 181.2, 185.5);
const FRIDAY = day('2026-12-11', 183, 184, 179.6, 181);
/** Each test's own reader, so one test's tries never count towards another's limit in a minute. */
let visit = 0;
let reader = '';

const ask = async <T = Record<string, unknown>>(body: object) => {
  const response = await POST(new NextRequest('http://localhost/api/trading/practice-orders', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': `203.0.113.${visit}` } }));
  return { status: response.status, ...((await response.json()) as { ok: boolean; reason?: string } & T) };
};
const place = (over: object = {}) => ask<{ id?: string; checkAgain?: boolean }>({ action: 'place', id: ID, symbol: 'AAPL', shares: 5, limit: 180, ...over });
const offer = (symbol = 'AAPL') => ask<PracticeLimitOffer>({ action: 'offer', symbol }) as Promise<PracticeLimitOffer & { status: number; reason?: string }>;
const view = async (id = ID) => (await ask<{ order: PracticeOrderView }>({ action: 'view', id })).order;
const account = async () => {
  const response = await readAccount();
  return { status: response.status, ...((await response.json()) as PaperAccountSummary) };
};
const free = (summary: PaperAccountSummary) => Number((summary.equity - summary.marketValue - (summary.setAside ?? 0)).toFixed(2));
const orderRow = (id = ID) => rowsOf('paper_orders').find((row) => row.id === id)!;
const trades = () => rowsOf('paper_trades');
/** What five shares at US$180 keep back in a US dollar account. */
const KEPT = setAsideFor(5, 180, { perUnit: 1, changes: false });

beforeEach(() => {
  visit += 1;
  reader = `reader-${visit}`;
  Object.assign(db, { user: reader, signInError: null, tables: { profiles: [{ id: reader, base_currency: 'USD' }], paper_accounts: [{ id: 'acct', user_id: reader, name: 'Lyra Paper', starting_cash: 5000, currency: 'USD', created_at: '2026-12-01T00:00:00Z' }] }, fail: {}, before: null, saveFails: null, saveLost: false, noSide: false, nextId: 1 });
  Object.assign(market, { price: 190, scanned: '2026-12-08T21:30:00Z', days: { AAPL: [TUESDAY] }, status: 'read', lastDayFinished: true, splits: [] as Split[], kept: null, asked: 0, never: false, usd: 1.5 });
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(PLACED) });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://accounts.example');
  vi.stubGlobal('fetch', () => Promise.reject(new Error('the network was used')));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the ticket', () => {
  it('is given the price, the cash, the days it could buy on and three months of closes', async () => {
    expect(await offer()).toMatchObject({
      ok: true, symbol: 'AAPL', company: 'Apple', price: 190, currency: 'USD', account: 'USD', cash: 5000, money: { perUnit: 1, changes: false }, firstDay: '2026-12-09', endsOn: '2027-03-08',
      line: [{ day: '2026-10-09', close: 171 }, { day: '2026-12-07', close: 188 }, { day: '2026-12-08', close: 190 }],
    });
  });

  it('leaves out an amount the practice cash cannot cover once an order has set some aside', async () => {
    const before = (await offer()).amounts;
    await place({ shares: 24, limit: 189 });
    const after = await offer();
    expect(after.cash).toBe(Number((5000 - setAsideFor(24, 189, { perUnit: 1, changes: false })).toFixed(2)));
    expect(after.amounts.length).toBeLessThan(before.length);
    expect(after.amounts.every((amount) => amount <= after.cash)).toBe(true);
  });

  it('says a copy with no accounts has nowhere to keep one', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    expect(await offer()).toMatchObject({ ok: false, reason: 'A waiting order is kept in an account, and this copy of Lyra has none.' });
  });

  it('asks a visitor to sign in, and says when a sign-in could not be checked', async () => {
    db.user = null;
    expect(await offer()).toMatchObject({ status: 401, signIn: true });
    db.signInError = { name: 'AuthUnknownError' };
    expect((await offer()).status).toBe(503);
  });

  it('refuses anything it was not built for', async () => {
    for (const body of [{ action: 'place', id: ID, symbol: 'AAPL', shares: 5, limit: 180, side: 'sell' }, { action: 'place', id: 'mine', symbol: 'AAPL', shares: 5, limit: 180 }, { action: 'place', id: ID, symbol: 'AAPL', shares: 1.5, limit: 180 }, { action: 'fill', id: ID }]) {
      expect((await ask(body)).status).toBe(400);
    }
    expect(rowsOf('paper_orders')).toEqual([]);
  });
});

describe('placing one', () => {
  it('keeps a waiting order, buys nothing, and sets its most cost aside', async () => {
    expect(await place()).toMatchObject({ ok: true, id: ID });
    expect(orderRow()).toMatchObject({ user_id: reader, symbol: 'AAPL', side: 'buy', order_type: 'limit', quantity: 5, limit_price: 180, status: 'open', reason_code: 'practice_limit:2026-12-08' });
    expect(trades()).toEqual([]);
    const summary = await account();
    expect(summary.waiting).toEqual([{ id: ID, symbol: 'AAPL', quantity: 5, limit: 180, currency: 'USD', setAside: KEPT, endsOn: '2027-03-08' }]);
    expect(summary).toMatchObject({ equity: 5000, setAside: KEPT });
    expect(free(summary)).toBe(Number((5000 - KEPT).toFixed(2)));
  });

  it('places one order however many times the same one is sent', async () => {
    // Only the answer was lost, and it is read back.
    db.fail['paper_orders.insert'] = { code: '', lost: true };
    expect(await place()).toMatchObject({ ok: true, id: ID });
    expect(await place()).toMatchObject({ ok: true, id: ID });
    await Promise.all([place(), place()]);
    expect(rowsOf('paper_orders')).toHaveLength(1);
  });

  it('says so when it was not saved, and places it on the next press', async () => {
    db.fail['paper_orders.insert'] = { code: '57014' };
    expect(await place()).toMatchObject({ ok: false, reason: 'No order was placed because Lyra could not save it, so try again.' });
    expect(rowsOf('paper_orders')).toEqual([]);
    expect((await place()).ok).toBe(true);
  });

  it.each([[190, 'at the price'], [195, 'over the price']])('does not place a limit of %d, %s', async (limit) => {
    expect(await place({ limit })).toMatchObject({ ok: false, checkAgain: true, reason: 'No order was placed because the share is now at your price or under it.' });
    expect(rowsOf('paper_orders')).toEqual([]);
  });

  it('checks the price again, so one that fell under the limit since the ticket opened is not placed', async () => {
    market.price = 179;
    expect((await place()).ok).toBe(false);
  });

  it('does not set aside more than the practice cash', async () => {
    expect(await place({ shares: 28 })).toMatchObject({ ok: false, checkAgain: true, reason: 'No order was placed.', lines: ['More than your practice cash.', expect.any(String)] });
    expect((await place({ shares: 20 })).ok).toBe(true);
    // 5,000 less 3,600 and its fee leaves room for seven more at US$180, not eight.
    expect((await place({ id: other(1), shares: 8 })).ok).toBe(false);
    expect((await place({ id: other(1), shares: 7 })).ok).toBe(true);
  });

  it('stops at twenty', async () => {
    for (let n = 1; n <= 20; n += 1) add('paper_orders', { id: other(n), user_id: reader, paper_account_id: 'acct', symbol: 'AAPL', side: 'buy', order_type: 'limit', quantity: 1, limit_price: 1, status: 'open', reason_code: 'practice_limit:2026-12-08', filled_at: null, created_at: PLACED });
    expect(await place()).toMatchObject({ ok: false, reason: 'You have 20 orders waiting, which is the most there can be.' });
  });

  it("keeps each reader's orders apart", async () => {
    await place();
    db.user = `another-${visit}`;
    expect(await ask({ action: 'view', id: ID })).toMatchObject({ status: 404, ok: false });
    expect(await ask({ action: 'cancel', id: ID })).toMatchObject({ status: 404, ok: false });
    expect(orderRow().status).toBe('open');
  });

  it('changes the money for a share in another currency, with its cost', async () => {
    db.tables.paper_accounts![0]!.currency = 'AUD';
    await place({ shares: 2 });
    const kept = setAsideFor(2, 180, { perUnit: 1.5, changes: true });
    expect(kept).toBeGreaterThan(2 * 180 * 1.5);
    expect((await account()).setAside).toBe(kept);
  });
});

describe('once its price is reached', () => {
  beforeEach(async () => {
    await place();
    market.days = { AAPL: [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] };
    at('2026-12-13T02:00:00Z');
  });

  it('is bought at the limit on the day it was reached, as one trade with that day on it', async () => {
    const summary = await account();
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ symbol: 'AAPL', quantity: 5, entry_price: 180, source_order_id: ID, entry_time: '2026-12-11T21:00:00.000Z' });
    expect(orderRow()).toMatchObject({ status: 'filled', filled_at: '2026-12-11T21:00:00.000Z' });
    // Its own line stands for it, with no second one beside it.
    expect(rowsOf('paper_orders')).toHaveLength(1);
    expect(summary.waiting).toBeUndefined();
    expect(summary.setAside).toBeUndefined();
    expect(summary.positions).toMatchObject([{ symbol: 'AAPL', quantity: 5 }]);
    expect(summary.finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'filled', on: '2026-12-11' }]);
    expect(rowsOf('paper_trade_ideas')[0]).toMatchObject({ bought_at: '2026-12-11T21:00:00.000Z' });
  });

  it('is bought once however often the account is opened, even twice at once', async () => {
    await Promise.all([account(), account(), settlePracticeOrders()]);
    await account();
    expect(trades()).toHaveLength(1);
    expect(rowsOf('paper_positions')).toMatchObject([{ quantity: 5 }]);
    expect(orderRow().status).toBe('filled');
  });

  it('is bought at the open when the day opened under the limit', async () => {
    market.days.AAPL = [TUESDAY, WEDNESDAY, day('2026-12-10', 176, 178, 174)];
    await account();
    expect(trades()[0]).toMatchObject({ entry_price: 176.18, entry_time: '2026-12-10T21:00:00.000Z' });
    expect((await view()).outcome).toMatchObject({ state: 'filled', open: true, price: 176.18 });
  });

  it('is never refused by the cash it set aside itself', async () => {
    db.tables.paper_accounts![0]!.starting_cash = KEPT;
    await account();
    expect(trades()).toHaveLength(1);
    expect(orderRow().status).toBe('filled');
  });

  it('ends, and says why, when the practice cash no longer covers it', async () => {
    db.tables.paper_accounts![0]!.starting_cash = 100;
    const summary = await account();
    expect(trades()).toEqual([]);
    expect(orderRow().status).toBe('ended');
    expect(summary.finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'short', on: '2026-12-11' }]);
    expect((await view()).outcome).toEqual({ state: 'short', on: '2026-12-11' });
  });

  it('cannot be cancelled: it was already bought', async () => {
    const answer = await ask<{ order: PracticeOrderView }>({ action: 'cancel', id: ID });
    expect(answer.order.outcome).toMatchObject({ state: 'filled', on: '2026-12-11', price: 180 });
    expect(trades()).toHaveLength(1);
  });

  it('is not bought when it was cancelled a moment before', async () => {
    db.before = { table: 'paper_orders', run: () => void (orderRow().status = 'cancelled') };
    await account();
    expect(trades()).toEqual([]);
    expect(orderRow().status).toBe('cancelled');
  });

  it('is finished on the next visit when the save was refused, and until then cannot be cancelled', async () => {
    db.saveFails = '57014';
    const summary = await account();
    expect(summary.waiting).toMatchObject([{ id: ID, notChecked: true }]);
    expect((await view()).outcome).toEqual({ state: 'saving', on: '2026-12-11' });
    await ask({ action: 'cancel', id: ID });
    expect(orderRow().status).toBe('open');
    db.saveFails = null;
    await account();
    expect(trades()).toHaveLength(1);
    expect(orderRow().status).toBe('filled');
  });

  it("is not bought again when only the save's answer was lost", async () => {
    db.saveLost = true;
    await account();
    db.saveLost = false;
    await account();
    expect(trades()).toHaveLength(1);
    expect(orderRow().status).toBe('filled');
  });

  it('is shown with what it cost, the day it was bought and the day that did it', async () => {
    await account();
    const order = await view();
    expect(order.outcome).toMatchObject({ state: 'filled', on: '2026-12-11', price: 180, open: false, low: 179.6 });
    expect(order.outcome.state === 'filled' && order.outcome.paid).toBe(KEPT);
    expect(order.bars.map((bar) => bar.day)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  });

  it('stays bought when the prices are later read another way', async () => {
    await account();
    market.days.AAPL = [TUESDAY, WEDNESDAY, THURSDAY, day('2026-12-11', 183, 184, 182)];
    expect((await view()).outcome).toMatchObject({ state: 'filled', price: 180 });
  });
});

describe('while it waits', () => {
  beforeEach(() => place());

  it('reads no prices before a day that could buy it', async () => {
    at('2026-12-09T01:00:00Z');
    await account();
    expect(market.asked).toBe(0);
    expect(orderRow().status).toBe('open');
  });

  it('does not count a day that is still trading', async () => {
    market.days.AAPL = [TUESDAY, day('2026-12-09', 181, 182, 179)];
    market.lastDayFinished = false;
    at('2026-12-09T18:00:00Z');
    await account();
    expect(orderRow()).toMatchObject({ status: 'open', filled_at: null });
    market.lastDayFinished = true;
    at('2026-12-09T23:00:00Z');
    await account();
    expect(orderRow().status).toBe('filled');
  });

  it('shows the last days, its price and the cash that comes back', async () => {
    market.days.AAPL = [TUESDAY, WEDNESDAY, THURSDAY];
    at('2026-12-11T01:00:00Z');
    expect(await view()).toMatchObject({ outcome: { state: 'waiting' }, limit: 180, quantity: 5, split: false, firstDay: '2026-12-09', endsOn: '2027-03-08', today: '2026-12-10', setAside: { amount: KEPT, currency: 'USD' }, bars: [{ day: '2026-12-08' }, { day: '2026-12-09' }, { day: '2026-12-10', close: 185.5 }] });
  });

  it('draws no bar for a day that is still trading', async () => {
    market.days.AAPL = [TUESDAY, WEDNESDAY, day('2026-12-10', 184, 185, 183)];
    market.lastDayFinished = false;
    at('2026-12-10T18:00:00Z');
    expect((await view()).bars.map((bar) => bar.day)).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('gives the cash back when it is cancelled, once and for good', async () => {
    const answer = await ask<{ order: PracticeOrderView }>({ action: 'cancel', id: ID });
    expect(answer).toMatchObject({ ok: true, order: { outcome: { state: 'cancelled' } } });
    const summary = await account();
    expect(free(summary)).toBe(5000);
    expect(summary.waiting).toBeUndefined();
    expect(summary.finished).toBeUndefined();
    market.days.AAPL = [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY];
    at('2026-12-13T02:00:00Z');
    await account();
    expect(trades()).toEqual([]);
  });

  it('stops at a day with no prices, says so, and can still be cancelled', async () => {
    market.days.AAPL = [TUESDAY, WEDNESDAY, FRIDAY];
    at('2026-12-13T02:00:00Z');
    expect((await account()).waiting).toMatchObject([{ id: ID, notChecked: true, setAside: KEPT }]);
    expect(trades()).toEqual([]);
    const order = await view();
    expect(order.outcome).toEqual({ state: 'not_checked', what: { day: '2026-12-10' } });
    expect(order.bars.at(-1)?.day).toBe('2026-12-09');
    expect(await ask({ action: 'cancel', id: ID })).toMatchObject({ order: { outcome: { state: 'cancelled' } } });
  });

  it('is not checked when the source or the splits do not answer, and nothing is bought on a guess', async () => {
    market.days.AAPL = [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY];
    at('2026-12-13T02:00:00Z');
    market.status = 'unread';
    expect((await account()).waiting).toMatchObject([{ notChecked: true }]);
    expect((await view()).outcome).toEqual({ state: 'not_checked', what: 'prices' });
    Object.assign(market, { status: 'read', splits: null });
    expect((await account()).waiting).toMatchObject([{ notChecked: true }]);
    expect((await view()).outcome).toEqual({ state: 'not_checked', what: 'splits' });
    expect(trades()).toEqual([]);
  });

  it('never holds the account up: one that is slow is read next time', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: new Date('2026-12-13T02:00:00Z') });
    market.never = true;
    const asked = account();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await asked).toMatchObject({ status: 200, waiting: [{ id: ID, notChecked: true }] });
  });

  it('is not left out when the orders cannot be read: the account is then not read either', async () => {
    db.fail['paper_orders.select'] = { code: '57014' };
    expect((await account()).status).toBe(503);
    expect((await account()).status).toBe(200);
  });

  it('says so when only the orders that are over cannot be read, and still shows the account', async () => {
    db.fail['paper_orders.select'] = { code: '57014', after: 1 };
    expect(await account()).toMatchObject({ status: 200, finishedNotRead: true, waiting: [{ id: ID }] });
    expect(await account()).not.toHaveProperty('finishedNotRead');
  });
});

describe('when its 90 days are over', () => {
  /** Every weekday from the 9th, none of them down to US$180. The lowest is US$181.20. */
  const quiet = () => {
    const days: DayBar[] = [TUESDAY];
    for (let time = Date.parse('2026-12-09T12:00:00Z'); time <= Date.parse('2027-03-09T12:00:00Z'); time += 86_400_000) {
      const date = new Date(time).toISOString().slice(0, 10);
      if (![0, 6].includes(new Date(time).getUTCDay())) days.push(day(date, 188, 190, date === '2027-02-03' ? 181.2 : 184));
    }
    return days;
  };
  beforeEach(() => place());

  it('still counts its last day, then ends with nothing bought', async () => {
    market.days.AAPL = quiet();
    at('2027-03-08T23:00:00Z');
    await account();
    expect(orderRow().status).toBe('open');
    at('2027-03-09T23:00:00Z');
    const summary = await account();
    expect(orderRow()).toMatchObject({ status: 'ended', filled_at: null });
    expect(trades()).toEqual([]);
    expect(free(summary)).toBe(5000);
    expect(summary.finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'ended', on: '2027-03-08' }]);
    const { outcome } = await view();
    expect(outcome).toMatchObject({ state: 'ended', unreadDay: null });
    if (outcome.state !== 'ended') throw new Error('it did not end');
    expect(outcome.lows[0]).toEqual({ day: '2026-12-09', low: 184 });
    expect(outcome.lows.at(-1)?.day).toBe('2027-03-08');
    expect(Math.min(...outcome.lows.map((one) => one.low))).toBe(181.2);
  });

  it('says which day it could not read, and draws no days as if it had', async () => {
    market.days.AAPL = quiet().filter((one) => one.date !== '2027-01-14');
    at('2027-03-09T23:00:00Z');
    await account();
    expect((await view()).outcome).toEqual({ state: 'ended', unreadDay: '2027-01-14', lows: [] });
  });

  it('leaves the list a month later', async () => {
    market.days.AAPL = quiet();
    at('2027-03-09T23:00:00Z');
    await account();
    at('2027-04-20T23:00:00Z');
    expect((await account()).finished).toBeUndefined();
  });
});

describe('a share that split while it waited', () => {
  const split = { date: '2026-12-10', factor: 10, label: '10-for-1' };
  beforeEach(async () => {
    await place();
    // The source restates every day before the split too.
    market.days.AAPL = [day('2026-12-08', 18.9, 19.1, 18.7, 19), day('2026-12-09', 18.8, 19, 18.5, 18.6), day('2026-12-10', 18.4, 18.6, 18.12, 18.55), day('2026-12-11', 18.3, 18.4, 17.96, 18.1)];
    market.splits = [split];
    at('2026-12-13T02:00:00Z');
  });

  it('buys the same money in the new shares', async () => {
    await account();
    expect(trades()[0]).toMatchObject({ quantity: 50, entry_price: 18 });
    expect(await view()).toMatchObject({ quantity: 50, limit: 18, split: true, outcome: { state: 'filled', price: 18, paid: KEPT } });
  });

  it('keeps a buy from before the split in the shares of its own day', async () => {
    market.splits = [{ ...split, date: '2026-12-14' }];
    market.days.AAPL!.push(day('2026-12-14', 18.2, 18.4, 18.1));
    market.scanned = '2026-12-14T21:30:00Z';
    at('2026-12-14T23:00:00Z');
    await account();
    expect(trades()[0]).toMatchObject({ quantity: 5, entry_price: 180, entry_time: '2026-12-11T21:00:00.000Z' });
    expect((await account()).positions).toMatchObject([{ quantity: 50 }]);
    expect((await view()).outcome).toMatchObject({ state: 'filled', price: 18 });
  });

  it('asks for the splits again before it saves a buy, and saves none on a list kept from before', async () => {
    // No split in the kept list, and the prices as they were: on that list alone it would buy.
    market.days.AAPL = [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY];
    market.kept = [];
    market.splits = null;
    expect((await account()).waiting).toMatchObject([{ notChecked: true }]);
    expect(trades()).toEqual([]);
    market.splits = [];
    await account();
    expect(trades()).toHaveLength(1);
  });

  it('buys nothing when the prices were restated and the split is not listed yet', async () => {
    market.splits = [];
    expect((await account()).waiting).toMatchObject([{ notChecked: true }]);
    expect(trades()).toEqual([]);
  });
});

describe('a share on the Australian exchange', () => {
  it('is saved on the day it was bought in Sydney', async () => {
    db.tables.paper_accounts![0]!.currency = 'AUD';
    market.scanned = '2026-12-08T05:30:00Z';
    at('2026-12-08T06:00:00Z');
    expect((await place({ symbol: 'BHP.AX' })).ok).toBe(true);
    market.days = { 'BHP.AX': [day('2026-12-08', 189, 191, 187), day('2026-12-09', 184, 186, 179)] };
    at('2026-12-09T07:00:00Z');
    await account();
    expect(trades()[0]).toMatchObject({ entry_price: 180, entry_time: '2026-12-09T05:00:00.000Z' });
    expect((await view()).outcome).toMatchObject({ state: 'filled', on: '2026-12-09' });
  });
});

// ---- Selling, with the figures of practice-account-orders-v3-c.html: six shares bought at US$150 each -------------

const LATER = '2026-12-13T02:00:00Z';
const TUE = day('2026-12-08', 149, 152, 147, 150);
const WED = day('2026-12-09', 148, 151, 144, 147);
/** It opens a long way under the stop and under the limit too. */
const GAP = day('2026-12-10', 126, 130, 124, 128.2);
/** It opens over the stop and falls through it. */
const SLIDE = day('2026-12-10', 145, 146, 138, 139);
const UP = day('2026-12-11', 130, 136, 129, 134);

const buyRow = (quantity: number, price: number, when: string, priceDay: string) => {
  const paper_account_id = db.tables.paper_accounts![0]!.id;
  add('paper_trades', { user_id: reader, paper_account_id, symbol: 'AAPL', entry_time: when, entry_price: price, quantity, fees: 3, signal_snapshot: { priceDay }, risk_snapshot: {}, source_order_id: null, exit_time: null, exit_price: null, realised_pnl: null });
  const held = rowsOf('paper_positions')[0];
  if (held) Object.assign(held, { average_price: (Number(held.average_price) * Number(held.quantity) + price * quantity) / (Number(held.quantity) + quantity), quantity: Number(held.quantity) + quantity });
  else add('paper_positions', { user_id: reader, paper_account_id, symbol: 'AAPL', quantity, average_price: price });
};
const holding = () => {
  Object.assign(market, { price: 150, days: { AAPL: [TUE] } });
  buyRow(6, 150, '2026-12-08T21:45:00Z', '2026-12-08');
};
type Wait = { sells: string; stop?: number; limit?: number; id?: string };
const wait = (over: Wait) => ask<{ checkAgain?: boolean }>({ action: 'sell', id: ID, symbol: 'AAPL', ...over });
const sellOffer = (symbol = 'AAPL') => ask<PracticeSaleOffer>({ action: 'sell_offer', symbol });
const sellNow = (over: object = {}) => ask({ action: 'sell_now', symbol: 'AAPL', shares: 6, price: 150, ...over }) as Promise<{ status: number } & SoldNow>;
const sale = async (id = ID) => (await ask<{ order: PracticeSaleView }>({ action: 'view', id })).order;
const sold = () => trades().filter((row) => row.exit_time);
const comes = (...days: DayBar[]) => {
  market.days.AAPL = [TUE, WED, ...days];
  at(LATER);
};

describe('selling at the latest price', () => {
  beforeEach(holding);

  it('is offered with what is held, what it cost and what it brings in after the fee', async () => {
    expect(await sellOffer()).toMatchObject({
      ok: true, symbol: 'AAPL', company: 'Apple', price: 150, currency: 'USD', oldDay: null, shares: 6, paid: 150, account: 'USD', waiting: null, firstDay: '2026-12-09', endsOn: '2027-03-08',
      now: { price: 149.85, bringsIn: 896.1, currencyCost: false },
    });
  });

  it('sells every share once, and says what it made', async () => {
    expect(await sellNow()).toMatchObject({ ok: true, symbol: 'AAPL', shares: 6, price: 149.85, currency: 'USD', made: -6.9 });
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(sold()).toMatchObject([{ exit_price: 149.85, exit_reason: 'manual_close' }]);
    expect(await sellNow()).toMatchObject({ ok: false, reason: 'Your practice account holds no AAPL shares.' });
    expect(sold()).toHaveLength(1);
  });

  it.each([[{ price: 151 }, 'the price'], [{ shares: 5 }, 'the shares']] as Array<[object, string]>)('sells nothing when %o is not %s any more, and asks for another look', async (over) => {
    expect(await sellNow(over)).toMatchObject({ ok: false, checkAgain: true, reason: 'Nothing was sold yet.' });
    expect(sold()).toEqual([]);
  });

  it('cancels an order waiting on the same shares, there and at the command line', async () => {
    await wait({ sells: 'stop', stop: 140 });
    expect((await sellNow()).ok).toBe(true);
    expect(orderRow().status).toBe('cancelled');
    holding();
    await wait({ sells: 'stop', stop: 140, id: other(2) });
    expect(await runPaperBotCommand('close AAPL', { source: 'none' } as unknown as AiCreds, reader, reader)).toMatchObject({ ok: true, kind: 'closed' });
    expect(orderRow(other(2)).status).toBe('cancelled');
  });

  it('is not made at today\'s price when a stop had sold them days before', async () => {
    await wait({ sells: 'stop', stop: 140 });
    comes(GAP);
    expect(await runPaperBotCommand('close AAPL', { source: 'none' } as unknown as AiCreds, reader, reader)).toMatchObject({ ok: false, kind: 'no_position' });
    expect(sold()).toMatchObject([{ exit_price: 125.87, exit_time: '2026-12-10T21:00:00.000Z' }]);
  });

  it('has nothing to offer for a share the account does not hold', async () => {
    expect(await sellOffer('BHP.AX')).toMatchObject({ ok: false, reason: 'Your practice account holds no BHP.AX shares.' });
    expect(await wait({ sells: 'stop', stop: 140 })).toMatchObject({ ok: true });
    db.tables.paper_trades = [];
    db.tables.paper_positions = [];
    expect(await wait({ sells: 'stop', stop: 140, id: other(2) })).toMatchObject({ ok: false });
  });
});

describe('setting a sale that waits', () => {
  beforeEach(holding);

  it.each([
    [{ sells: 'stop', stop: 140 }, { stop_price: 140, limit_price: null }],
    [{ sells: 'limit', limit: 160 }, { stop_price: null, limit_price: 160 }],
    [{ sells: 'stop_limit', stop: 140, limit: 135 }, { stop_price: 140, limit_price: 135 }],
  ] as Array<[Wait, object]>)('keeps %o as one line, and sells nothing', async (over, prices) => {
    expect(await wait(over)).toMatchObject({ ok: true, id: ID });
    expect(orderRow()).toMatchObject({ side: 'sell', order_type: over.sells, quantity: 6, status: 'open', reason_code: 'practice_sell:2026-12-08', ...prices });
    expect(sold()).toEqual([]);
    const summary = await account();
    // It keeps no practice cash back: what it sells is in the shares already.
    expect(summary).toMatchObject({ setAside: 0, waiting: [{ id: ID, symbol: 'AAPL', quantity: 6, sells: over.sells, limit: over.limit ?? null, setAside: 0, endsOn: '2027-03-08' }] });
    expect(summary.waiting![0]!.stop).toBe(over.stop);
  });

  it('is placed once however many times the same one is sent', async () => {
    db.fail['paper_orders.insert'] = { code: '', lost: true };
    for (let press = 0; press < 3; press += 1) expect(await wait({ sells: 'stop', stop: 140 })).toMatchObject({ ok: true, id: ID });
    expect(rowsOf('paper_orders')).toHaveLength(1);
  });

  it.each([
    [{ sells: 'stop', stop: 150 }, 'No order was placed because the share is now at your stop or under it.'],
    [{ sells: 'limit', limit: 149 }, 'No order was placed because the share is now at your price or over it.'],
    [{ sells: 'stop_limit', stop: 140, limit: 141 }, 'Your limit goes at your stop or below it.'],
    [{ sells: 'stop' }, 'Enter a price.'],
  ] as Array<[Wait, string]>)('refuses %o and says why', async (over, reason) => {
    expect(await wait(over)).toMatchObject({ ok: false, reason });
    expect(rowsOf('paper_orders')).toEqual([]);
  });

  it('lets one sale wait on a share, with a limit buy beside it', async () => {
    await wait({ sells: 'stop', stop: 140 });
    expect(await wait({ sells: 'limit', limit: 160, id: other(2) })).toMatchObject({ ok: false, checkAgain: true, reason: 'No order was placed because one already waits on these shares.' });
    expect((await sellOffer()).waiting).toEqual({ id: ID, sells: 'stop' });
    expect((await place({ id: other(3), limit: 140 })).ok).toBe(true);
    expect((await account()).waiting).toHaveLength(2);
  });

  it('refuses a kind it does not know, and a sale with nothing said about the price seen', async () => {
    for (const body of [{ action: 'sell', id: ID, symbol: 'AAPL', sells: 'market' }, { action: 'sell', id: ID, symbol: 'AAPL', sells: 'stop', stop: 140, shares: 3 }, { action: 'sell_now', symbol: 'AAPL', shares: 6 }]) {
      expect((await ask(body)).status).toBe(400);
    }
  });
});

describe('a sale that waits, once its price is reached', () => {
  beforeEach(holding);

  it('is a stop that sells where the day opened, well under it', async () => {
    await wait({ sells: 'stop', stop: 140 });
    comes(GAP);
    const summary = await account();
    expect(sold()).toMatchObject([{ exit_price: 125.87, exit_time: '2026-12-10T21:00:00.000Z', exit_reason: `order:${ID}`, realised_pnl: -150.78 }]);
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(summary.waiting).toBeUndefined();
    expect(summary.finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'filled', on: '2026-12-10', sells: 'stop' }]);
    // Its own line stands for it, with no second one beside it.
    expect(rowsOf('paper_orders')).toMatchObject([{ status: 'filled', filled_at: '2026-12-10T21:00:00.000Z' }]);
    const order = await sale();
    expect(order).toMatchObject({ sells: 'stop', stop: 140, limit: null, quantity: 6, held: 0, outcome: { state: 'filled', on: '2026-12-10', price: 125.87, made: -144.78, day: { open: 126, high: 130, low: 124 } } });
    expect(order.bars.map((bar) => bar.day)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
  });

  it('is a stop that sells at the stop when the day falls through it', async () => {
    await wait({ sells: 'stop', stop: 140 });
    comes(SLIDE);
    await account();
    expect((await sale()).outcome).toMatchObject({ state: 'filled', price: 139.86, made: -60.84 });
  });

  it('is a stop with a limit that sells nothing on a day under both, then at the limit', async () => {
    await wait({ sells: 'stop_limit', stop: 140, limit: 135 });
    comes(GAP);
    // Thursday evening in New York: Friday has no prices because it has not come, not because they were missed.
    at('2026-12-11T02:00:00Z');
    const summary = await account();
    expect(sold()).toEqual([]);
    expect(summary.waiting).toMatchObject([{ id: ID, sells: 'stop_limit', stop: 140, limit: 135 }]);
    expect(await sale()).toMatchObject({ held: 6, paid: 150, outcome: { state: 'waiting', stopReachedOn: '2026-12-10' }, bars: [{}, {}, { close: 128.2 }] });
    comes(GAP, UP);
    await account();
    expect((await sale()).outcome).toMatchObject({ state: 'filled', on: '2026-12-11', price: 135, made: -90 });
  });

  it('is a limit that sells at its price, or at a better open', async () => {
    await wait({ sells: 'limit', limit: 160 });
    comes(day('2026-12-10', 155, 161, 154));
    await account();
    expect((await sale()).outcome).toMatchObject({ state: 'filled', price: 160, made: 60 });
  });

  it('leaves the shares bought since it was set', async () => {
    await wait({ sells: 'stop', stop: 140 });
    at('2026-12-09T15:00:00Z');
    buyRow(4, 146, '2026-12-09T15:00:00Z', '2026-12-09');
    comes(GAP);
    await account();
    expect(sold()).toMatchObject([{ quantity: 6 }]);
    expect(rowsOf('paper_positions')).toMatchObject([{ quantity: 4, average_price: 146 }]);
  });

  it.each(['paper_trades.update', 'paper_positions.delete'])('is finished on the next visit, and sold once, when %s was refused', async (step) => {
    await wait({ sells: 'stop', stop: 140 });
    comes(GAP);
    db.fail[step] = { code: '57014' };
    expect((await account()).waiting).toMatchObject([{ id: ID, notChecked: true }]);
    expect((await ask<{ order: PracticeSaleView }>({ action: 'cancel', id: ID })).order.outcome).toMatchObject({ state: 'filled' });
    await account();
    expect(sold()).toMatchObject([{ exit_price: 125.87, realised_pnl: -150.78 }]);
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(orderRow().status).toBe('filled');
  });

  it('is sold once however often the account is opened, even twice at once', async () => {
    await wait({ sells: 'stop', stop: 140 });
    comes(GAP);
    await Promise.all([account(), account(), settlePracticeOrders()]);
    await account();
    expect(sold()).toHaveLength(1);
    expect(orderRow().status).toBe('filled');
  });

  it('does nothing once it is cancelled', async () => {
    await wait({ sells: 'stop', stop: 140 });
    expect((await ask<{ order: PracticeSaleView }>({ action: 'cancel', id: ID })).order.outcome).toEqual({ state: 'cancelled' });
    comes(GAP);
    const summary = await account();
    expect(sold()).toEqual([]);
    expect(summary.waiting).toBeUndefined();
  });

  it('is cancelled on the next visit when the shares were sold by hand and it was not', async () => {
    await wait({ sells: 'stop', stop: 140 });
    db.fail['paper_orders.update'] = { code: '57014' };
    expect((await sellNow()).ok).toBe(true);
    expect(orderRow().status).toBe('open');
    comes(GAP);
    await account();
    expect(orderRow().status).toBe('cancelled');
    expect(sold()).toMatchObject([{ exit_price: 149.85 }]);
  });

  it('sells nothing on a guess: a day with no prices is said', async () => {
    await wait({ sells: 'stop', stop: 140 });
    market.days.AAPL = [TUE, WED, UP];
    at(LATER);
    expect((await account()).waiting).toMatchObject([{ id: ID, notChecked: true }]);
    expect((await sale()).outcome).toEqual({ state: 'not_checked', what: { day: '2026-12-10' } });
    expect(sold()).toEqual([]);
  });

  it('sells the same money in the new shares after a split', async () => {
    await wait({ sells: 'stop', stop: 140 });
    market.splits = [{ date: '2026-12-10', factor: 10, label: '10-for-1' }];
    market.days.AAPL = [day('2026-12-08', 14.9, 15.2, 14.7, 15), day('2026-12-09', 14.8, 15.1, 14.4, 14.7), day('2026-12-10', 12.6, 13, 12.4, 12.82)];
    at(LATER);
    await account();
    expect(sold()).toMatchObject([{ exit_price: 12.59 }]);
    expect(await sale()).toMatchObject({ split: true, quantity: 60, stop: 14, outcome: { state: 'filled', price: 12.59, made: -144.6 } });
  });

  it('is never a stop typed as a note when the shares were bought', async () => {
    add('paper_trade_ideas', { user_id: reader, paper_trade_id: trades()[0]!.id, symbol: 'AAPL', stop_price: 140 });
    comes(GAP);
    const summary = await account();
    expect(sold()).toEqual([]);
    expect(summary.waiting).toBeUndefined();
    expect(summary.finished).toBeUndefined();
  });
});

describe('a stop whose 90 days are over', () => {
  const calm = (missing?: string) => {
    const days: DayBar[] = [TUE];
    for (let time = Date.parse('2026-12-09T12:00:00Z'); time <= Date.parse('2027-03-09T12:00:00Z'); time += 86_400_000) {
      const date = new Date(time).toISOString().slice(0, 10);
      if (![0, 6].includes(new Date(time).getUTCDay()) && date !== missing) days.push(day(date, 150, date === '2027-02-03' ? 158.4 : 153, 145));
    }
    return days;
  };
  beforeEach(() => {
    holding();
    market.days.AAPL = calm();
  });

  it('stays in the list while the shares are held, and goes when a new one is set', async () => {
    await wait({ sells: 'stop', stop: 140 });
    at('2027-03-09T23:00:00Z');
    const ended = { id: ID, symbol: 'AAPL', end: 'ended', on: '2027-03-08', sells: 'stop', stays: true };
    expect((await account()).finished).toEqual([ended]);
    expect(sold()).toEqual([]);
    at('2027-05-20T23:00:00Z');
    expect((await account()).finished).toEqual([ended]);
    add('paper_orders', { id: other(2), user_id: reader, paper_account_id: 'acct', symbol: 'AAPL', side: 'sell', order_type: 'stop', quantity: 6, stop_price: 140, limit_price: null, status: 'cancelled', reason_code: 'practice_sell:2027-05-20', created_at: '2027-05-20T23:00:00Z', updated_at: '2027-05-20T23:00:00Z' });
    expect((await account()).finished).toBeUndefined();
  });

  it('is a limit sale that says how close it came', async () => {
    await wait({ sells: 'limit', limit: 160 });
    at('2027-03-09T23:00:00Z');
    expect((await account()).finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'ended', on: '2027-03-08', sells: 'limit' }]);
    const { outcome } = await sale();
    if (outcome.state !== 'ended') throw new Error('it did not end');
    expect(Math.max(...outcome.highs.map((one) => one.high))).toBe(158.4);
    market.days.AAPL = calm('2027-01-14');
    expect((await sale()).outcome).toEqual({ state: 'ended', unreadDay: '2027-01-14', highs: [] });
  });
});

describe('the biggest fall overnight', () => {
  const days = [day('2026-12-07', 101, 102, 99, 100), day('2026-12-08', 98, 100, 97, 99), day('2026-12-10', 80, 86, 79, 85), day('2026-12-11', 86, 88, 85, 87)];
  it('is from one close to the next open, and a day that is missing is not a night', () => {
    expect(biggestOvernightFall(days, 'AAPL')).toEqual({ percent: 2, from: { day: '2026-12-07', price: 100 }, to: { day: '2026-12-08', price: 98 }, since: '2026-12-07' });
  });
  it('is nothing when no day opened lower, or there are too few days', () => {
    expect(biggestOvernightFall(days.slice(2), 'AAPL')).toBeNull();
    expect(biggestOvernightFall([], 'AAPL')).toBeNull();
  });
});

// ---- Shorting, with the figures of practice-account-orders-v3-b.html: a share at US$100 ----------------------------

const ACCOUNT_ID = '7c1b6d2e-2222-4333-8444-555566667777';
const OPENED = day('2026-12-08', 99, 101, 98, 100);
const CALM = day('2026-12-09', 101, 106, 100, 104);
/** It climbs through the price the short closes itself at. */
const CLIMB = day('2026-12-10', 140, 152, 139, 150);
/** It opens a long way past that price. */
const LEAP = day('2026-12-10', 160, 165, 157, 163);
type ShortReply = { short: PracticeShortView; checkAgain?: boolean; lines?: string[] };
const short = (over: object = {}) => ask<{ id?: string; checkAgain?: boolean; lines?: string[] }>({ action: 'short', id: ID, symbol: 'AAPL', shares: 10, price: 100, ...over });
const shortOffer = (symbol = 'AAPL') => ask<PracticeShortOffer & { lines?: string[]; belowNought?: boolean }>({ action: 'short_offer', symbol });
const shortView = async () => (await ask<ShortReply>({ action: 'short_view', id: ID })).short;
/** Thursday evening in New York, with the days given after the one it was opened on. */
const until = (when: string, close: number, ...days: DayBar[]) => {
  market.days.AAPL = [OPENED, ...days];
  market.price = close;
  market.scanned = new Date(Date.parse(when) - 1_800_000).toISOString();
  at(when);
};
const THURSDAY_EVENING = '2026-12-10T22:00:00Z';
const shorting = (cash = 5000) => () => {
  Object.assign(market, { price: 100, days: { AAPL: [OPENED] } });
  Object.assign(db.tables.paper_accounts![0]!, { id: ACCOUNT_ID, starting_cash: cash, current_cash: cash });
};

describe('opening a pretend short', () => {
  beforeEach(shorting());

  it('is offered at the latest price, for amounts whose half the practice cash covers', async () => {
    expect(await shortOffer()).toMatchObject({ ok: true, symbol: 'AAPL', company: 'Apple', price: 100, currency: 'USD', account: 'USD', cash: 5000, money: { perUnit: 1, changes: false }, rate: null, smallest: 500, amounts: [500, 1000, 2000] });
    db.tables.paper_accounts![0]!.starting_cash = 600;
    expect((await shortOffer()).amounts).toEqual([500, 1000]);
  });

  it('is one row with its side on it, never shares held, and opened once however often it is sent', async () => {
    db.fail['paper_trades.insert'] = { code: '', lost: true };
    for (let press = 0; press < 3; press += 1) expect(await short()).toMatchObject({ ok: true, id: ID });
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ id: ID, side: 'short', quantity: 10, entry_price: 99.9, fees: 3, symbol: 'AAPL', paper_account_id: ACCOUNT_ID });
    expect(rowsOf('paper_positions')).toEqual([]);
  });

  it('sets half the sale aside, and the account adds up', async () => {
    await short();
    const summary = await account();
    expect(summary.shorts).toMatchObject([{ id: ID, symbol: 'AAPL', quantity: 10, soldAt: 99.9, closesAt: 149.1, setAside: 499.5, made: -4 }]);
    expect(summary).toMatchObject({ equity: 4996, marketValue: 0, behindShorts: 495.5, positions: [], shortsKept: true });
    expect((await offer('MSFT')).cash).toBe(4500.5);
    const typed = await runPaperBotCommand('positions', { source: 'none' } as unknown as AiCreds, reader, reader);
    expect(typed.lines[0]).toMatch(/^AAPL short {2}10 @ US\$99\.90 {2}-> US\$100\.00 {2}-4$/);
  });

  it.each([
    ['one of a share already shorted', async () => { await short(); }, 'You already have a pretend short of AAPL.'],
    ['a share that is held', async () => { buyRow(6, 100, '2026-12-08T21:45:00Z', '2026-12-08'); }, 'Your practice account holds AAPL shares.'],
    ['a share a waiting buy is for', async () => { expect((await place({ limit: 90 })).ok).toBe(true); }, 'You have a pretend order waiting to buy AAPL.'],
    ['a share of a few dollars', async () => { market.price = 4.9; }, 'AAPL is under US$5 a share.'],
  ] as Array<[string, () => Promise<void>, string]>)('refuses %s, and says why', async (_what, first, reason) => {
    await first();
    expect(await shortOffer()).toMatchObject({ ok: false, reason, lines: [expect.any(String)] });
    expect(await short({ id: other(2), price: market.price })).toMatchObject({ ok: false, reason });
    expect(trades().filter((row) => row.id === other(2))).toEqual([]);
  });

  it('opens nothing at a price the ticket did not show, or past the practice cash', async () => {
    market.price = 101;
    expect(await short()).toMatchObject({ ok: false, checkAgain: true, reason: 'Nothing was shorted yet.' });
    market.price = 100;
    expect(await short({ shares: 150 })).toMatchObject({ ok: false, checkAgain: true, reason: 'Nothing was shorted.', lines: ['More than your practice cash.', 'It sets aside US$7,492.50, and you have US$5,000.00.'] });
    expect(trades()).toEqual([]);
  });

  it('takes no buy of the same share while it is open', async () => {
    await short();
    expect(await offer()).toMatchObject({ ok: false, reason: 'You have a pretend short of AAPL.' });
    expect((await place({ limit: 90 })).ok).toBe(false);
    expect(rowsOf('paper_orders')).toEqual([]);
  });

  it('is not offered before the database can keep one, and the account still reads', async () => {
    db.noSide = true;
    expect(await shortOffer()).toMatchObject({ ok: false, reason: "Pretend shorts can't be kept just yet." });
    const summary = await account();
    expect(summary.equity).toBe(5000);
    expect(summary.shortsKept).toBeUndefined();
  });
});

describe('a pretend short once days have passed', () => {
  beforeEach(async () => {
    shorting()();
    await short();
  });

  it('stays open under its price and says what it has lost so far', async () => {
    until('2026-12-09T22:00:00Z', 104, CALM);
    const view = await shortView();
    expect(view).toMatchObject({ symbol: 'AAPL', quantity: 10, soldAt: 99.9, broughtIn: 996, setAside: 499.5, closesAt: 149.1, split: false, firstDay: '2026-12-08' });
    expect(view.outcome).toMatchObject({ state: 'open', price: 104, lost: 44, oldDay: null, unread: null });
    expect(trades()[0]!.exit_time ?? null).toBeNull();
  });

  it('closes itself on the day that reached its price, for what was set aside', async () => {
    until(THURSDAY_EVENING, 150, CALM, CLIMB);
    const summary = await account();
    expect(trades()[0]).toMatchObject({ exit_price: 149.25, realised_pnl: -499.5, exit_reason: 'short_closed_itself', exit_time: '2026-12-10T21:00:00.000Z' });
    expect(summary.shorts).toBeUndefined();
    expect(summary.closedShorts).toEqual([{ id: ID, symbol: 'AAPL', on: '2026-12-10', made: -499.5, itself: true, jumped: false }]);
    expect(summary).toMatchObject({ equity: 4500.5, closedTrades: 1 });
    const view = await shortView();
    expect(view.outcome).toMatchObject({ state: 'closed', on: '2026-12-10', price: 149.25, lost: 499.5, more: 0, below: null });
    expect(view.bars.map((bar) => bar.day)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
  });

  it('closes at the open of a day that jumped past it, and loses more than was set aside', async () => {
    until(THURSDAY_EVENING, 163, CALM, LEAP);
    expect((await account()).closedShorts).toMatchObject([{ made: -608.6, jumped: true }]);
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', price: 160.16, lost: 608.6, more: 109.1, day: { open: 160 }, below: null });
  });

  it('is closed once when two visits find it at once', async () => {
    until(THURSDAY_EVENING, 150, CALM, CLIMB);
    await Promise.all([account(), account()]);
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ realised_pnl: -499.5 });
  });

  it('stays open and says Lyra cannot tell when a day could not be read', async () => {
    until(THURSDAY_EVENING, 150, CLIMB);
    expect((await account()).shorts).toMatchObject([{ id: ID, notChecked: true }]);
    expect((await shortView()).outcome).toMatchObject({ state: 'open', unread: { what: { day: '2026-12-09' }, lastRead: { day: '2026-12-08', close: 100, lost: 4 } } });
    expect(trades()[0]!.exit_time ?? null).toBeNull();
  });

  it('says so when it has closed and that could not be saved, and saves it next time', async () => {
    until(THURSDAY_EVENING, 150, CALM, CLIMB);
    db.fail['paper_trades.update'] = { code: '57014' };
    expect((await account()).shorts).toMatchObject([{ id: ID, notChecked: true }]);
    db.fail['paper_trades.update'] = { code: '57014' };
    expect((await shortView()).outcome).toEqual({ state: 'saving', on: '2026-12-10' });
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', lost: 499.5 });
  });

  it('is bought back at the price shown, once', async () => {
    until('2026-12-09T22:00:00Z', 104, CALM);
    const buyBack = (price: number) => ask<ShortReply>({ action: 'buy_back', id: ID, price });
    expect(await buyBack(103)).toMatchObject({ ok: false, checkAgain: true, reason: 'Nothing was bought back yet.' });
    for (let press = 0; press < 2; press += 1) expect((await buyBack(104)).short.outcome).toMatchObject({ state: 'bought_back', on: '2026-12-09', price: 104.1, lost: 48 });
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ realised_pnl: -48, exit_reason: 'short_bought_back' });
    expect(await account()).toMatchObject({ equity: 4952, closedShorts: [{ itself: false, jumped: false, made: -48 }] });
  });

  it('is nobody else\'s to read', async () => {
    db.user = 'someone-else';
    expect(await ask({ action: 'short_view', id: ID })).toMatchObject({ status: 404, ok: false, gone: true });
  });
});

describe('a loss past everything they had', () => {
  /** Two MSFT shares cost US$183 of US$1,300, then twenty AAPL are shorted and jump. */
  beforeEach(async () => {
    shorting(1300)();
    add('paper_trades', { user_id: reader, paper_account_id: ACCOUNT_ID, symbol: 'MSFT', entry_time: '2026-12-08T21:45:00Z', entry_price: 90, quantity: 2, fees: 3, signal_snapshot: { priceDay: '2026-12-08' }, risk_snapshot: {}, source_order_id: null, exit_time: null, exit_price: null, realised_pnl: null });
    add('paper_positions', { user_id: reader, paper_account_id: ACCOUNT_ID, symbol: 'MSFT', quantity: 2, average_price: 90 });
    expect((await short({ shares: 20 })).ok).toBe(true);
    until(THURSDAY_EVENING, 163, CALM, LEAP);
  });
  const again = (id = ACCOUNT_ID) => ask<{ lines?: string[] }>({ action: 'start_again', account: id });

  it('shows the practice cash below nought and takes no new trade', async () => {
    expect((await account()).belowNought).toBe(-94.4);
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', lost: 1211.4, below: { had: 1117, lost: 1211.4, now: -94.4, currency: 'USD' } });
    expect(await shortOffer()).toMatchObject({ ok: false, reason: 'No new practice trades', belowNought: true });
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades' });
  });

  it('stays stopped once a share is sold and the practice cash is back over nought', async () => {
    await account();
    expect(trades().find((row) => row.id === ID)!.risk_snapshot).toMatchObject({ cash_after: -94.4 });
    expect((await sellNow({ symbol: 'MSFT', shares: 2, price: 163 })).ok).toBe(true);
    const summary = await account();
    expect(summary.positions).toEqual([]);
    expect(summary.belowNought).toBeCloseTo(228.28, 2);
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades', lines: ['You lost more than the cash you had.', 'Start again first.'] });
    expect(await again()).toMatchObject({ ok: true });
    expect((await account()).belowNought).toBeUndefined();
  });

  it('is not lifted or brought on by a later exchange rate', async () => {
    Object.assign(db.tables.paper_accounts![0]!, { currency: 'AUD', starting_cash: 1950 });
    const stopped = await account();
    expect(stopped.belowNought).toBeLessThan(0);
    const { below } = (await shortView()).outcome as Extract<PracticeShortView['outcome'], { state: 'closed' }>;
    market.usd = 1;
    const later = await account();
    // Counted at that rate the cash would be well over nought.
    expect(later.belowNought).toBeGreaterThan(0);
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades' });
    expect(((await shortView()).outcome as Extract<PracticeShortView['outcome'], { state: 'closed' }>).below!.now).toBe(below!.now);
  });

  it('opens nothing when what the account ended at, or the next one, was not saved, and the same press then works', async () => {
    for (const write of ['paper_accounts.update', 'paper_accounts.insert']) {
      db.fail[write] = { code: '57014' };
      expect(await again()).toMatchObject({ ok: false, changed: true, reason: 'Lyra could not start again just now.' });
      expect(rowsOf('paper_accounts')).toHaveLength(1);
      expect(rowsOf('paper_positions')).toEqual([]);
    }
    expect(await again()).toMatchObject({ ok: true });
    expect(rowsOf('paper_accounts')).toHaveLength(2);
    expect((await account()).last!.worth).toBeCloseTo(228.28, 2);
  });

  it('says what starting again closes and how the account ends, and changes nothing yet', async () => {
    const said = await ask<StartAgainOffer>({ action: 'start_again_offer' });
    expect(said).toMatchObject({ ok: true, account: ACCOUNT_ID, starts: { cash: 5000, currency: 'USD' }, open: ['2 MSFT'], count: 1, last: { currency: 'USD', lost: { amount: 1211.4, symbols: ['AAPL'] } } });
    // Two shares at US$162.84 less the fee, on US$94.40 below nought.
    expect(said.last.worth).toBeCloseTo(228.28, 2);
    expect(rowsOf('paper_accounts')).toHaveLength(1);
    expect(rowsOf('paper_positions')).toHaveLength(1);
  });

  it('closes what is open, keeps the account with its loss and opens one more, once', async () => {
    for (let press = 0; press < 2; press += 1) expect(await again()).toMatchObject({ ok: true });
    expect(rowsOf('paper_accounts')).toHaveLength(2);
    expect(rowsOf('paper_positions')).toEqual([]);
    const summary = await account();
    expect(summary).toMatchObject({ equity: 5000, fillCount: 0, last: { currency: 'USD', lost: { amount: 1211.4, symbols: ['AAPL'] }, shortId: ID, endedOn: '2026-12-11' } });
    expect(summary.belowNought).toBeUndefined();
    expect(summary.last!.worth).toBeCloseTo(228.28, 2);
    // The old account's short is still there to look back on, and shorting is open again.
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', lost: 1211.4 });
    expect((await shortOffer()).ok).toBe(true);
  });

  it('changes nothing when a price it needs cannot be read', async () => {
    market.price = 0;
    expect(await again()).toMatchObject({ ok: false, reason: 'Lyra could not start again just now.', lines: ['Nothing was changed.'] });
    expect(rowsOf('paper_accounts')).toHaveLength(1);
    expect(rowsOf('paper_positions')).toHaveLength(1);
  });
});

describe('starting again', () => {
  beforeEach(shorting());
  it('is only for an account below nought', async () => {
    expect(await ask({ action: 'start_again_offer' })).toMatchObject({ ok: false, reason: 'Your practice cash is not below nought.' });
    expect(await ask({ action: 'start_again', account: ACCOUNT_ID })).toMatchObject({ ok: false });
    expect(rowsOf('paper_accounts')).toHaveLength(1);
  });
});
