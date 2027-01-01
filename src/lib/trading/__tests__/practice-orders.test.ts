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
  /** Migration 174 is applied, so a whole sale is one save. Without it the older steps run. */
  wholeSale: false,
  /** Migration 178 is applied, so a market buy can wait for the open. */
  canWait: true,
  /** Asking whether it is applied fails with this code, or throws: the database is there and did not answer. */
  waitUnread: null as string | null,
  /** The database has no `side` on a trade yet, as before migration 182. */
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
  let asksToWait = false;
  let columns = '';
  const run = async () => {
    if (asksToWait && db.waitUnread === 'throws') throw new Error('fetch failed');
    if (asksToWait && (db.waitUnread !== null || !db.canWait)) return { data: null, error: { code: db.waitUnread ?? '42703' } };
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
    select: (given = '*') => ((columns = given), (asksToWait = name === 'paper_orders' && /\bplaced\b/.test(given)), query),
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

/** What save_practice_sale does (migration 164): one order line under the request's own id, the lots it sold and the position, all at one instant. No splits here. */
async function savePracticeSale(args: Row) {
  if (rowsOf('paper_orders').some((row) => row.id === args.p_request)) return { data: null, error: { code: '23505' } };
  // The real one reads its own running clock (clock_timestamp), so no two sales share an instant. The clock here is stopped.
  const now = new Date(Date.now() + rowsOf('paper_orders').filter((row) => row.reason_code === 'manual_close').length).toISOString();
  add('paper_orders', { id: args.p_request, user_id: db.user, paper_account_id: args.p_account, symbol: args.p_symbol, side: 'sell', order_type: 'market', quantity: args.p_quantity, status: 'filled', reason_code: 'manual_close', filled_at: now });
  for (const piece of args.p_pieces as Array<{ id: string; sold_original: number; purchase_fee: number; pnl: number }>) {
    const lot = rowsOf('paper_trades').find((row) => row.id === piece.id)!;
    const closed = { exit_time: now, exit_price: args.p_price, realised_pnl: piece.pnl, exit_reason: 'manual_close' };
    if (piece.sold_original === Number(lot.quantity)) Object.assign(lot, closed);
    else {
      add('paper_trades', { ...lot, id: `row-${db.nextId++}`, source_order_id: null, quantity: piece.sold_original, fees: piece.purchase_fee, ...closed });
      Object.assign(lot, { quantity: Number(lot.quantity) - piece.sold_original, fees: Number((Number(lot.fees) - piece.purchase_fee).toFixed(2)) });
    }
  }
  const position = rowsOf('paper_positions').find((row) => row.symbol === args.p_symbol)!;
  position.quantity = Number(position.quantity) - Number(args.p_quantity);
  if (db.saveLost) return { data: null, error: { code: '' } };
  return { data: { saved: true, quantity: args.p_quantity, request: args.p_request }, error: null };
}

/** What save_practice_close does (migration 174): every purchase sold, the holding and the order line, or none of them. */
async function savePracticeClose(args: Row) {
  if (!db.wholeSale) return { data: null, error: { code: 'PGRST202' } };
  if (db.saveFails) return { data: null, error: { code: db.saveFails } };
  const lots = args.p_lots as Array<{ id: string; quantity: number; sold: boolean; pnl: number | null }>;
  const open = rowsOf('paper_trades').filter((row) => row.symbol === args.p_symbol && !row.exit_time);
  const position = rowsOf('paper_positions').find((row) => row.symbol === args.p_symbol);
  if (!position || open.length !== lots.length || open.some((row) => !lots.some((lot) => lot.id === row.id && lot.quantity === row.quantity))) return { data: null, error: { code: '40001' } };
  const now = (args.p_sold_at as string | undefined) ?? new Date().toISOString();
  for (const lot of lots.filter((one) => one.sold)) {
    Object.assign(open.find((row) => row.id === lot.id)!, { exit_time: now, exit_price: args.p_price, realised_pnl: lot.pnl, exit_reason: args.p_order ? `order:${args.p_order}` : 'manual_close' });
  }
  const left = open.filter((row) => !row.exit_time);
  const quantity = left.reduce((sum, row) => sum + Number(row.quantity), 0);
  if (left.length) Object.assign(position, { quantity, average_price: left.reduce((sum, row) => sum + Number(row.quantity) * Number(row.entry_price), 0) / quantity });
  else db.tables.paper_positions = rowsOf('paper_positions').filter((row) => row !== position);
  if (args.p_order) Object.assign(rowsOf('paper_orders').find((row) => row.id === args.p_order)!, { status: 'filled', filled_at: now });
  else {
    for (const row of rowsOf('paper_orders').filter((one) => one.symbol === args.p_symbol && one.side === 'sell' && one.status === 'open' && !one.filled_at)) row.status = 'cancelled';
    add('paper_orders', { user_id: db.user, paper_account_id: args.p_account, symbol: args.p_symbol, side: 'sell', order_type: 'market', quantity: args.p_quantity, status: 'filled', reason_code: 'manual_close', filled_at: now });
  }
  if (db.saveLost) return { data: null, error: { code: '' } };
  return { data: { saved: true, sold: lots.filter((one) => one.sold).length }, error: null };
}

vi.mock('@/lib/supabase/server', () => ({
  getSessionUser: async () => (db.user ? { id: db.user } : null),
  createSupabaseServiceClient: () => ({ from: table }),
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null }, error: db.signInError }) },
    from: table,
    rpc: (name: string, args: Row) => (name === 'save_practice_close' ? savePracticeClose(args) : name === 'save_practice_sale' ? savePracticeSale(args) : savePaperFill(args)),
  }),
}));
vi.mock('@/lib/data', () => ({
  getDashboardData: async (history?: { receive: (series: unknown) => void }) => {
    history?.receive({ currency: 'USD', points: [{ date: '2026-06-01', value: 150 }, { date: '2026-10-09', value: 171 }, { date: '2026-12-07', value: 188 }, { date: '2026-12-08', value: 190 }] });
    const row = { ...demoDashboardData.signals.find((signal) => signal.close > 0)!, companyName: 'Apple', close: market.price, priceChange1d: 0.8, lastUpdated: market.scanned, priceFinal: market.lastDayFinished };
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
import { POST as postTry } from '@/app/api/trading/paper-try/route';
import { POST } from '@/app/api/trading/practice-orders/route';
import type { PaperAccountSummary } from '../paper-account-store';
import { claimFor, signClaim } from '../intent-signing';
import { buildPaperOrderIntent } from '../order-intent-builder';
import { runPaperBotCommand } from '../paper-bot-commands';
import type { PaperTryChecks, PaperTryOffer } from '../paper-try';
import { settlePracticeOrders, type PracticeLimitOffer, type PracticeOpenView, type PracticeOrderView, type PracticeSaleView } from '../practice-orders';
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

// Fifty isolated long-only journeys through the real route and account reader. Each has a distinct
// quantity/limit pair, an unread quote, then a later dated quote; no live market or account is used.
describe('fifty complete paper-long journeys', () => {
  it.each(Array.from({ length: 50 }, (_, index) => ({
    index: index + 1, shares: 1 + (index % 10), limit: 180 + Math.floor(index / 10),
  })))('journey $index: keeps cash and shares through a failed read and retry', async ({ shares, limit }) => {
    const initial = await account();
    expect(initial.positions).toEqual([]);
    expect(free(initial)).toBe(5000);
    expect(await place({ shares, limit })).toMatchObject({ ok: true });

    market.days = { AAPL: [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] };
    at('2026-12-13T02:00:00Z');
    market.status = 'unread';
    const pending = await account();
    expect(pending.waiting).toMatchObject([{ notChecked: true }]);
    expect(pending.positions).toEqual([]);
    expect(trades()).toEqual([]);
    expect(free(pending)).toBeLessThan(5000); // cash is reserved, not spent.

    market.status = 'read';
    const filled = await account();
    expect(filled.positions).toMatchObject([{ symbol: 'AAPL', quantity: shares }]);
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ symbol: 'AAPL', quantity: shares, source_order_id: ID });
    expect(filled.waiting).toBeUndefined();
    expect(free(filled)).toBeGreaterThanOrEqual(0);
    expect(free(filled)).toBeLessThan(5000);
    const again = await account();
    expect(again.positions).toMatchObject([{ symbol: 'AAPL', quantity: shares }]);
    expect(trades()).toHaveLength(1);
    expect(free(again)).toBe(free(filled));
  });
});

beforeEach(() => {
  visit += 1;
  reader = `reader-${visit}`;
  Object.assign(db, { user: reader, signInError: null, tables: { profiles: [{ id: reader, base_currency: 'USD' }], paper_accounts: [{ id: 'acct', user_id: reader, name: 'Lyra Paper', starting_cash: 5000, currency: 'USD', created_at: '2026-12-01T00:00:00Z' }] }, fail: {}, before: null, saveFails: null, saveLost: false, wholeSale: false, canWait: true, waitUnread: null, noSide: false, nextId: 1 });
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

describe("the reader's reason on a limit order", () => {
  const WORDS = { why: 'A good company, but only at a lower price.', wrongIf: 'fund', lookAgainDays: 20 };
  const reasons = () => rowsOf('paper_trade_reasons');
  const reached = () => {
    market.days = { AAPL: [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] };
    at('2026-12-13T02:00:00Z');
  };

  it('is asked for only where both the order and its trade can keep it', async () => {
    expect((await offer()).asksReason).toBe(true);
    db.fail['paper_trade_reasons.select'] = { code: 'PGRST205' };
    const without = await offer();
    expect(without).toMatchObject({ ok: true, price: 190 });
    expect(without).not.toHaveProperty('asksReason');
    db.canWait = false;
    expect(await offer()).not.toHaveProperty('asksReason');
  });

  it('waits with the order, and has no dates until it buys', async () => {
    expect(await place({ reason: WORDS })).toMatchObject({ ok: true, id: ID });
    expect(orderRow().placed).toEqual({ reason: WORDS });
    expect(reasons()).toEqual([]);
    expect((await view()).reason).toEqual({ given: WORDS, bought: null });
  });

  it('goes with the trade when it buys, dated the day it was written', async () => {
    await place({ reason: WORDS });
    reached();
    await account();
    expect(trades()).toHaveLength(1);
    expect(reasons()).toMatchObject([{ paper_trade_id: trades()[0]!.id, user_id: reader, why: WORDS.why, wrong_if: 'fund', wrong_words: null, look_again_days: 20 }]);
    // The order was placed on Tuesday and bought on Friday.
    expect(trades()[0]!.signal_snapshot).toMatchObject({ priceDay: '2026-12-11', reasonWrittenOn: '2026-12-08' });
    const { reason } = await view();
    expect(reason).toMatchObject({ given: WORDS, bought: { on: '2026-12-11', days: [{ days: 5, on: '2026-12-18' }, { days: 20, on: '2027-01-12' }, { days: 60 }] } });
    await account();
    expect(reasons()).toHaveLength(1);
  });

  it('keeps the trade, and the words with the order, when they could not be saved with it', async () => {
    await place({ reason: WORDS });
    reached();
    db.fail['paper_trade_reasons.insert'] = { code: '57014' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await account();
    expect(trades()).toHaveLength(1);
    expect(reasons()).toEqual([]);
    expect((await view()).reason?.given).toEqual(WORDS);
    // What is logged never holds the words.
    expect(JSON.stringify(warned.mock.calls)).not.toContain('good company');
    warned.mockRestore();
  });

  it('puts words that could not be saved with the trade there on the next visit, once', async () => {
    await place({ reason: WORDS });
    reached();
    db.fail['paper_trade_reasons.insert'] = { code: '57014' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await account();
    expect(reasons()).toEqual([]);
    warned.mockRestore();
    await account();
    await account();
    expect(trades()).toHaveLength(1);
    expect(reasons()).toMatchObject([{ paper_trade_id: trades()[0]!.id, user_id: reader, why: WORDS.why }]);
  });

  it('still shows the account when the words kept so far cannot be read', async () => {
    await place({ reason: WORDS });
    reached();
    await account();
    db.fail['paper_trade_reasons.select'] = { code: '57014' };
    expect(await account()).toMatchObject({ fillCount: 1, finished: [{ id: ID, end: 'filled' }] });
    expect(reasons()).toHaveLength(1);
  });

  it('can be skipped, and then nothing says there was one', async () => {
    await place();
    expect(orderRow()).not.toHaveProperty('placed');
    expect(await view()).not.toHaveProperty('reason');
    reached();
    await account();
    expect(reasons()).toEqual([]);
    expect(trades()[0]!.signal_snapshot).not.toHaveProperty('reasonWrittenOn');
  });

  it('keeps the first words when the same order is sent again with others', async () => {
    await place({ reason: WORDS });
    expect(await place({ reason: { why: 'Something else' } })).toMatchObject({ ok: true, id: ID });
    expect(rowsOf('paper_orders')).toHaveLength(1);
    expect((await view()).reason?.given).toEqual(WORDS);
  });

  it('stays on an order that was cancelled, and is kept with no trade', async () => {
    await place({ reason: WORDS });
    await ask({ action: 'cancel', id: ID });
    expect(await view()).toMatchObject({ outcome: { state: 'cancelled' }, reason: { given: WORDS, bought: null } });
    expect(reasons()).toEqual([]);
  });

  it('refuses a stop, which a limit buy does not have, and a reason with no answer in it', async () => {
    for (const reason of [{ wrongIf: 'stop' }, {}, { wrongIf: 'own' }, { why: 'x'.repeat(301) }, { why: 'Yes', score: 99 }]) expect((await place({ reason })).status).toBe(400);
    expect(rowsOf('paper_orders')).toEqual([]);
  });

  it('leaves out words this app did not write, and still buys', async () => {
    await place();
    orderRow().placed = { reason: { wrongIf: 'stop' } };
    expect(await view()).not.toHaveProperty('reason');
    reached();
    await account();
    expect(trades()).toHaveLength(1);
    expect(reasons()).toEqual([]);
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

  it('is set against the fund at its own open when it is bought as the day opens', async () => {
    market.days = { AAPL: [TUESDAY, day('2026-12-09', 175, 177, 172, 176)], QQQ: [day('2026-12-09', 600, 615, 598, 612)] };
    await account();
    expect(orderRow()).toMatchObject({ status: 'filled', filled_at: '2026-12-09T21:00:00.000Z' });
    expect(rowsOf('paper_trade_ideas')[0]).toMatchObject({ index_symbol: 'QQQ', index_entry_price: 600 });
  });

  it.each([
    ['the fund has no open that day', [{ ...day('2026-12-09', 600, 615, 598, 612), range: null }]],
    ['the fund has no such day', []],
  ])('has no fund price when %s', async (_what, fund) => {
    market.days = { AAPL: [TUESDAY, day('2026-12-09', 175, 177, 172, 176)], QQQ: fund };
    await account();
    expect(rowsOf('paper_trade_ideas')[0]).toMatchObject({ index_symbol: 'QQQ', index_entry_price: null });
  });

  it('never takes the open of the fund for a price reached later in the day', async () => {
    market.days = { ...market.days, QQQ: [day('2026-12-11', 600, 615, 598, 612)] };
    await account();
    expect(rowsOf('paper_trade_ideas')[0]!.index_entry_price).not.toBe(600);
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
    // Nothing on the page shows the order any more, so the account says there was one: what it starts with is fixed.
    expect(summary.ordered).toBe(true);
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
    expect(summary.ordered).toBe(true);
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

describe('a buy that waits for the open', () => {
  const tryIt = async <T = Record<string, unknown>>(body: object) => {
    const response = await postTry(new NextRequest('http://localhost/api/trading/paper-try', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': `203.0.113.${visit}` } }));
    return { status: response.status, ...((await response.json()) as { ok: boolean; reason?: string } & T) };
  };
  type Bought = { waits?: { id: string; opens: { at: string; day: string; shut: string[]; trading: boolean } }; order: { quantity: number }; checks: PaperTryChecks | null };
  const REASON = { why: 'Sales are growing', lookAgainDays: 20 };
  let sent: Record<string, unknown> = {};
  /** Both taps of the sheet. */
  const buy = async ({ symbol = 'AAPL', shares = 5, stopPrice = 170, reason }: { symbol?: string; shares?: number; stopPrice?: number; reason?: object } = {}) => {
    const offered = await tryIt<PaperTryOffer>({ action: 'offer', symbol, shares });
    sent = { action: 'buy', id: offered.id, symbol, quantity: shares, token: offered.sizes[0]!.token, idea: { cameFrom: 'stock_page', stopPrice }, ...(reason ? { reason } : {}) };
    return { offered, ...(await tryIt<Bought>(sent)) };
  };
  const waits = () => rowsOf('paper_orders').find((row) => row.reason_code === 'practice_open')!;
  const shown = async (id = String(waits().id)) => (await ask<{ order: PracticeOpenView }>({ action: 'view', id })).order;
  /** The market has opened on Wednesday, and is still trading. */
  const opened = () => {
    market.days = { AAPL: [TUESDAY, WEDNESDAY], QQQ: [day('2026-12-09', 600, 615, 598, 612)] };
    market.lastDayFinished = false;
    at('2026-12-09T15:00:00Z');
  };

  it('buys nothing when it is pressed, says when it will and sets the money aside', async () => {
    const answer = await buy();
    expect(answer.offered.opens).toMatchObject({ at: '2026-12-09T14:30:00.000Z', day: '2026-12-09', shut: [], trading: false });
    expect(answer).toMatchObject({ ok: true, waits: { id: waits().id, opens: { at: '2026-12-09T14:30:00.000Z' } } });
    expect(trades()).toEqual([]);
    expect(rowsOf('paper_orders')).toHaveLength(1);
    expect(waits()).toMatchObject({ user_id: reader, symbol: 'AAPL', side: 'buy', order_type: 'market', quantity: 5, status: 'open', placed: { price: 190, priceDay: '2026-12-08' } });
    const summary = await account();
    expect(summary).toMatchObject({ buysWait: true, equity: 5000, positions: [], waiting: [{ id: waits().id, symbol: 'AAPL', company: 'Apple', quantity: 5, opens: { at: '2026-12-09T14:30:00.000Z' } }] });
    expect(summary.setAside).toBeGreaterThan(5 * 190);
    expect(free(summary)).toBeLessThan(5000 - 5 * 190);
    expect(await shown()).toMatchObject({ outcome: { state: 'waiting', opened: false }, pressed: 190, setAside: { amount: summary.setAside, currency: 'USD' } });
  });

  it('never buys before the open, even with that day already in the prices', async () => {
    await buy();
    market.days = { AAPL: [TUESDAY, WEDNESDAY] };
    at('2026-12-09T14:29:00Z');
    await account();
    expect(trades()).toEqual([]);
  });

  it('is bought at the opening price once the market has opened, not the price that was seen', async () => {
    await buy();
    const { id } = waits();
    opened();
    const summary = await account();
    // The open was 188, with the usual 0.1% added.
    expect(trades()).toHaveLength(1);
    expect(trades()[0]).toMatchObject({ symbol: 'AAPL', quantity: 5, entry_price: 188.19, entry_time: '2026-12-09T14:30:00.000Z', source_order_id: id });
    expect(waits()).toMatchObject({ status: 'filled', filled_at: '2026-12-09T14:30:00.000Z' });
    expect(rowsOf('paper_orders')).toHaveLength(1);
    expect(summary.waiting).toBeUndefined();
    expect(summary.finished).toEqual([{ id, symbol: 'AAPL', end: 'filled', on: '2026-12-09', opens: true }]);
    expect(rowsOf('paper_trade_ideas')[0]).toMatchObject({ index_symbol: 'QQQ', index_entry_price: 600, bought_at: '2026-12-09T14:30:00.000Z' });
  });

  it('keeps what Lyra said when it was pressed, not what it says at the open', async () => {
    const { score } = demoDashboardData.signals.find((signal) => signal.close > 0)!;
    await buy();
    market.price = 150;
    opened();
    await account();
    expect(trades()[0]!.signal_snapshot).toMatchObject({ score, priceDay: '2026-12-09', pressed: { price: 190, priceDay: '2026-12-08' } });
    expect(await shown()).toMatchObject({ score, pressed: 190, outcome: { state: 'filled', price: 188.19, at: '2026-12-09T14:30:00.000Z' } });
  });

  it('never shows or keeps a score that was written into the line by hand', async () => {
    await buy();
    const { placed } = waits() as { placed: { reading: string } };
    placed.reading = JSON.stringify({ signal: { score: 99 } });
    expect((await shown()).score).toBeNull();
    opened();
    await account();
    expect(trades()[0]!.signal_snapshot).not.toHaveProperty('score');
  });

  it("keeps the reader's reason until there is a trade to keep it with", async () => {
    expect((await buy({ reason: REASON })).ok).toBe(true);
    expect(rowsOf('paper_trade_reasons')).toEqual([]);
    opened();
    await account();
    expect(rowsOf('paper_trade_reasons')).toHaveLength(1);
    expect(JSON.stringify(rowsOf('paper_trade_reasons')[0])).toContain('Sales are growing');
    expect(trades()[0]!.signal_snapshot).toMatchObject({ reasonWrittenOn: '2026-12-08' });
  });

  it('tries the words again on the next visit when they could not be saved with the trade', async () => {
    await buy({ reason: REASON });
    opened();
    db.fail['paper_trade_reasons.insert'] = { code: '57014' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await account();
    expect(trades()).toHaveLength(1);
    expect(rowsOf('paper_trade_reasons')).toEqual([]);
    warned.mockRestore();
    await account();
    expect(rowsOf('paper_trade_reasons')).toMatchObject([{ paper_trade_id: trades()[0]!.id, why: REASON.why }]);
  });

  it("says on the order's own screen that a reason is kept with it, and only then", async () => {
    await buy({ reason: REASON });
    expect((await shown()).reasonKept).toBe(true);
    db.tables.paper_orders = [];
    at('2026-12-08T22:05:00Z');
    await buy();
    expect(await shown()).not.toHaveProperty('reasonKept');
  });

  it('is one buy however many times it is sent, and is bought once', async () => {
    const first = await buy();
    expect(await tryIt<Bought>(sent)).toMatchObject({ ok: true, waits: { id: first.waits!.id } });
    expect(rowsOf('paper_orders')).toHaveLength(1);
    expect(await tryIt({ action: 'bought', id: sent.id, symbol: 'AAPL', quantity: 5, token: sent.token })).toMatchObject({ ok: true, bought: false, waits: { id: first.waits!.id } });
    opened();
    await Promise.all([account(), account()]);
    expect(trades()).toHaveLength(1);
    expect((await tryIt(sent)).ok).toBe(false);
    expect(trades()).toHaveLength(1);
    expect(await tryIt({ action: 'bought', id: sent.id, symbol: 'AAPL', quantity: 5, token: sent.token })).toMatchObject({ ok: true, bought: true });
  });

  it('is found when only the answer to placing it was lost', async () => {
    db.fail['paper_orders.insert'] = { code: '', lost: true };
    expect(await buy()).toMatchObject({ ok: true, waits: { id: waits().id } });
    expect(rowsOf('paper_orders')).toHaveLength(1);
  });

  it('says nothing was bought when it could not be saved', async () => {
    db.fail['paper_orders.insert'] = { code: '57014' };
    expect(await buy()).toMatchObject({ ok: false });
    expect(rowsOf('paper_orders')).toEqual([]);
    expect(trades()).toEqual([]);
  });

  it('gives the money back when it is cancelled, and is never bought after', async () => {
    await buy();
    const id = String(waits().id);
    expect((await ask<{ order: PracticeOpenView }>({ action: 'cancel', id })).order.outcome).toEqual({ state: 'cancelled' });
    expect(free(await account())).toBe(5000);
    opened();
    await account();
    expect(trades()).toEqual([]);
  });

  it('is not bought when the open costs more than the practice cash, and says by how much', async () => {
    await buy({ shares: 26 });
    market.days = { AAPL: [TUESDAY, day('2026-12-09', 193, 195, 192, 194)] };
    at('2026-12-09T22:00:00Z');
    const summary = await account();
    expect(trades()).toEqual([]);
    expect(free(summary)).toBe(5000);
    expect(summary.finished).toMatchObject([{ end: 'short', on: '2026-12-09', opens: true }]);
    const { outcome } = await shown();
    expect(outcome).toMatchObject({ state: 'short', by: { price: 193.19, cash: 5000, currency: 'USD' } });
    expect((outcome as Extract<PracticeOpenView['outcome'], { state: 'short' }>).by!.cost).toBeGreaterThan(26 * 193.19);
  });

  it('says so while the opening price has not come in, and can still be cancelled', async () => {
    await buy();
    at('2026-12-09T14:40:00Z');
    expect((await shown()).outcome).toEqual({ state: 'waiting', opened: true });
    expect((await ask({ action: 'cancel', id: waits().id })).ok).toBe(true);
    expect(waits().status).toBe('cancelled');
  });

  it('waits over a weekend and a holiday, and counts its checks from the day it buys', async () => {
    // New York is shut on Friday 25 December, so a buy on Thursday night waits until Monday the 28th.
    at('2026-12-24T23:00:00Z');
    market.scanned = '2026-12-24T18:00:00Z';
    const answer = await buy();
    expect(answer.waits!.opens).toMatchObject({ at: '2026-12-28T14:30:00.000Z', shut: ['2026-12-25'] });
    expect(answer.checks!.days[0]!.on > '2026-12-28').toBe(true);
  });

  it('waits for the following open when the market is trading, so no price of today can fill it', async () => {
    at('2026-12-08T16:00:00Z');
    expect((await buy()).waits!.opens).toMatchObject({ at: '2026-12-09T14:30:00.000Z', trading: true });
  });

  it('opens in Sydney for an Australian share', async () => {
    db.tables.paper_accounts![0]!.currency = 'AUD';
    expect((await buy({ symbol: 'BHP.AX', shares: 2 })).waits!.opens).toMatchObject({ at: '2026-12-08T23:00:00.000Z', exchange: 'ASX', day: '2026-12-09' });
  });

  it('buys at once, as before, until the database can keep one', async () => {
    db.canWait = false;
    const answer = await buy();
    expect(answer.offered.opens).toBeUndefined();
    expect(answer.waits).toBeUndefined();
    expect(trades()).toHaveLength(1);
    expect(waits()).toBeUndefined();
    expect(await account()).not.toHaveProperty('buysWait');
  });

  // A statement timeout, a gateway with no code of its own, and a request that never got there.
  it.each(['57014', '', 'throws'])('buys nothing at the price that has gone when it could not be read whether it can wait (%s)', async (code) => {
    const offered = await tryIt<PaperTryOffer>({ action: 'offer', symbol: 'AAPL', shares: 5 });
    db.waitUnread = code;
    const pressed = { action: 'buy', id: offered.id, symbol: 'AAPL', quantity: 5, token: offered.sizes[0]!.token, idea: { cameFrom: 'stock_page' } };
    expect(await tryIt(pressed)).toMatchObject({ ok: false, reason: 'Nothing was bought because Lyra could not save it, so try again.' });
    expect(trades()).toEqual([]);
    expect(rowsOf('paper_orders')).toEqual([]);
    // The same press sent again, once it can be read, waits as it said it would.
    db.waitUnread = null;
    expect((await tryIt<Bought>(pressed)).waits).toMatchObject({ opens: { at: '2026-12-09T14:30:00.000Z' } });
    expect(trades()).toEqual([]);
  });

  // The moments after the column is added: a read finds it, and a save is still told there is none.
  it('buys nothing when the save alone is told there is no place for it, and waits when sent again', async () => {
    const offered = await tryIt<PaperTryOffer>({ action: 'offer', symbol: 'AAPL', shares: 5 });
    const pressed = { action: 'buy', id: offered.id, symbol: 'AAPL', quantity: 5, token: offered.sizes[0]!.token, idea: { cameFrom: 'stock_page' } };
    db.fail['paper_orders.insert'] = { code: 'PGRST204' };
    expect(await tryIt(pressed)).toMatchObject({ ok: false, reason: 'Nothing was bought because Lyra could not save it, so try again.' });
    expect([trades(), rowsOf('paper_orders')]).toEqual([[], []]);
    expect((await tryIt<Bought>(pressed)).waits).toBeDefined();
    expect([trades().length, rowsOf('paper_orders').length]).toEqual([0, 1]);
  });

  it('offers nothing while it cannot tell when a buy would happen', async () => {
    db.waitUnread = '57014';
    const said = { ok: false, reason: 'Lyra could not read your practice account, so try again.' };
    expect(await tryIt({ action: 'offer', symbol: 'AAPL', shares: 5 })).toMatchObject(said);
    expect(await ask({ action: 'offer', symbol: 'AAPL' })).toMatchObject(said);
    expect(await account()).not.toHaveProperty('buysWait');
  });

  it('waits when it is typed as a command too', async () => {
    const intent = buildPaperOrderIntent({ userId: 'local', symbol: 'AAPL', side: 'buy', quantity: 3, referencePrice: 190, signalSnapshot: { symbol: 'AAPL' }, evidenceRefs: [], now: new Date() });
    const token = signClaim(claimFor(intent, reader, 'approved', false));
    const done = await runPaperBotCommand('execute', { source: 'none' } as unknown as AiCreds, reader, reader, { intent: { ...intent, status: 'approved' }, token });
    expect(done).toMatchObject({ ok: true, kind: 'waits_for_open', draft: null });
    expect(trades()).toEqual([]);
    expect(waits()).toMatchObject({ quantity: 3, status: 'open' });
  });

  it('keeps its share from being shorted while it waits', async () => {
    shorting()();
    expect((await buy({ stopPrice: 90 })).ok).toBe(true);
    const said = { ok: false, reason: 'You have a pretend order waiting to buy AAPL.', lines: ['Cancel that order before you short the share.'] };
    expect(await shortOffer()).toMatchObject(said);
    expect(await short()).toMatchObject(said);
    expect(trades()).toEqual([]);
    expect((await ask({ action: 'cancel', id: waits().id })).ok).toBe(true);
    expect((await short()).ok).toBe(true);
  });

  it('is refused, with no money set aside, when its share was shorted after the sheet opened', async () => {
    shorting()();
    const offered = await tryIt<PaperTryOffer>({ action: 'offer', symbol: 'AAPL', shares: 5 });
    expect((await short()).ok).toBe(true);
    const pressed = { action: 'buy', id: offered.id, symbol: 'AAPL', quantity: 5, token: offered.sizes[0]!.token, idea: { cameFrom: 'stock_page' } };
    expect(await tryIt(pressed)).toMatchObject({ ok: false, reason: 'Nothing was bought because you have a pretend short of this share, so buy that back first.' });
    expect(rowsOf('paper_orders')).toEqual([]);
    expect(trades()).toHaveLength(1);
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

  const ledger = () => structuredClone(['paper_trades', 'paper_positions', 'paper_orders', 'paper_equity_snapshots'].map(rowsOf));

  it('refuses a price before the newest buy without closing even the older lot, then accepts a later price', async () => {
    buyRow(2, 150, '2026-12-09T21:45:00Z', '2026-12-09');
    at('2026-12-10T22:00:00Z');
    market.scanned = '2026-12-08T21:30:00Z';
    const before = ledger();
    expect(await sellNow({ shares: 8 })).toMatchObject({ ok: false, reason: expect.stringContaining('sale dates') });
    expect(ledger()).toEqual(before);
    market.scanned = '2026-12-10T21:30:00Z';
    expect(await sellNow({ shares: 8 })).toMatchObject({ ok: true, shares: 8 });
    expect(sold()).toHaveLength(2);
  });

  it('refuses a same-session sale one second before the buy and allows the exact timestamp', async () => {
    at('2026-12-08T21:44:59Z');
    const before = ledger();
    expect(await sellNow()).toMatchObject({ ok: false, reason: expect.stringContaining('sale dates') });
    expect(ledger()).toEqual(before);
    at('2026-12-08T21:45:00Z');
    expect((await sellNow()).ok).toBe(true);
    expect(sold()[0]?.exit_time).toBe('2026-12-08T21:45:00.000Z');
  });

  it('uses the exchange day of a legacy buy with no recorded price day', async () => {
    trades()[0]!.signal_snapshot = {};
    market.scanned = '2026-12-07T21:30:00Z';
    const before = ledger();
    expect(await sellNow()).toMatchObject({ ok: false, reason: expect.stringContaining('sale dates') });
    expect(ledger()).toEqual(before);
  });

  it('does not write a sale with no purchase timestamp or a future price session', async () => {
    market.scanned = '2026-12-09T21:30:00Z';
    const before = ledger();
    expect((await sellNow()).ok).toBe(false);
    expect(ledger()).toEqual(before);
    market.scanned = '2026-12-08T21:30:00Z';
    trades()[0]!.entry_time = null;
    const undated = ledger();
    expect(await sellNow()).toMatchObject({ ok: false, reason: expect.stringContaining('sale dates') });
    expect(ledger()).toEqual(undated);
  });

  it.each(['2026-02-29', '2026-12-31'])('refuses a contradictory purchase price day %s', async (priceDay) => {
    trades()[0]!.signal_snapshot = { priceDay };
    const before = ledger();
    expect(await sellNow()).toMatchObject({ ok: false, reason: expect.stringContaining('sale dates') });
    expect(ledger()).toEqual(before);
  });

  it('allows a market sale during the next session while the last bar is still forming', async () => {
    at('2026-12-09T16:00:00Z');
    market.scanned = '2026-12-09T15:59:00Z';
    market.lastDayFinished = false;
    market.days.AAPL = [TUE, WED];
    expect(await sellNow()).toMatchObject({ ok: true, price: 149.85 });
  });

  it('allows a disclosed old price from the purchase session even when bought on a weekend', async () => {
    at('2026-12-16T22:00:00Z');
    Object.assign(trades()[0]!, { entry_time: '2026-12-12T16:00:00Z', signal_snapshot: { priceDay: '2026-12-11' } });
    market.scanned = '2026-12-11T21:30:00Z';
    expect(await sellOffer()).toMatchObject({ ok: true, oldDay: '2026-12-11' });
    expect((await sellNow()).ok).toBe(true);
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

describe('selling some of the shares', () => {
  beforeEach(holding);
  const part = (over: object = {}) => sellNow({ quantity: 2, selectionId: other(1), ...over });

  it('answers the same sale sent again with the sale it made, and sells nothing more', async () => {
    const first = await part();
    // 2 x (149.85 - 150), less a third of the US$3 paid to buy six and the US$3 to sell.
    expect(first).toMatchObject({ ok: true, symbol: 'AAPL', shares: 2, price: 149.85, currency: 'USD', made: -4.3 });
    // The price has moved since, and the answer is still the price it was sold at.
    market.price = 151;
    expect(await part()).toEqual(first);
    expect(sold()).toHaveLength(1);
    expect(rowsOf('paper_positions')).toMatchObject([{ quantity: 4 }]);
  });

  it('finds a sale that was saved when only its answer was lost', async () => {
    db.saveLost = true;
    expect(await part()).toMatchObject({ ok: true, shares: 2, price: 149.85, made: -4.3 });
    expect(sold()).toHaveLength(1);
  });

  it('never says nothing was sold when it could not read whether the sale is saved', async () => {
    await part();
    for (const unread of ['paper_orders.select', 'paper_trades.select']) {
      db.fail[unread] = { code: '57014' };
      const again = await part();
      expect(again).toMatchObject({ ok: false, look: true, reason: 'Lyra could not check whether this sale is saved, so look at your practice account first.' });
      db.fail = {};
    }
    expect(sold()).toHaveLength(1);
    // Read again, it is found.
    expect(await part()).toMatchObject({ ok: true, shares: 2 });
  });

  it('never shows one reader the sale of another', async () => {
    await part();
    for (const row of [...rowsOf('paper_orders'), ...trades()]) row.user_id = 'someone-else';
    expect(await part()).toMatchObject({ ok: false });
  });
});

/**
 * Fifty practice journeys that differ in what happens and not only in size. Every figure on the right was worked out
 * apart from the app, in decimals: the fee is the larger of US$3 and 0.1%, a sale is 0.1% under the price, and part of
 * a buy takes its share of the buy's fee. `sells` is each part sale: shares, what it made, shares left, cash after.
 */
interface Bought {
  how: 'reached' | 'gap' | 'christmas' | 'new year';
  shares: number; limit: number; /** Where the day opened, under the limit. */ open?: number; close: number;
  paid: number; fee: number; each: number; sells: Array<[number, number, number, number]>;
}
const BOUGHT: Bought[] = [
  { how: 'reached', shares: 2, limit: 188, close: 191.2, paid: 188, fee: 3, each: 191.01, sells: [[1, -1.49, 1, 4809.01]] },
  { how: 'reached', shares: 3, limit: 187.5, close: 176.4, paid: 187.5, fee: 3, each: 176.22, sells: [[2, -27.56, 1, 4783.94]] },
  { how: 'reached', shares: 4, limit: 186, close: 201.35, paid: 186, fee: 3, each: 201.15, sells: [[1, 11.4, 3, 4451.15], [2, 25.8, 1, 4850.45]] },
  { how: 'reached', shares: 5, limit: 185.25, close: 185.3, paid: 185.25, fee: 3, each: 185.11, sells: [[4, -5.96, 1, 4808.19]] },
  { how: 'reached', shares: 6, limit: 184, close: 160.7, paid: 184, fee: 3, each: 160.54, sells: [[5, -122.8, 1, 4692.7]] },
  { how: 'reached', shares: 7, limit: 183.4, close: 199.9, paid: 183.4, fee: 3, each: 199.7, sells: [[3, 44.61, 4, 4309.3], [3, 44.62, 1, 4905.4]] },
  { how: 'reached', shares: 8, limit: 182, close: 182.2, paid: 182, fee: 3, each: 182.02, sells: [[1, -3.36, 7, 3720.02]] },
  { how: 'reached', shares: 9, limit: 181.75, close: 170.05, paid: 181.75, fee: 3, each: 169.88, sells: [[8, -100.63, 1, 4717.29]] },
  { how: 'reached', shares: 10, limit: 180, close: 210.6, paid: 180, fee: 3, each: 210.39, sells: [[4, 117.36, 6, 4035.56], [5, 147.45, 1, 5084.51]] },
  { how: 'reached', shares: 11, limit: 179.5, close: 179.1, paid: 179.5, fee: 3, each: 178.92, sells: [[6, -8.12, 5, 4093.02]] },
  { how: 'reached', shares: 12, limit: 178, close: 150.8, paid: 178, fee: 3, each: 150.65, sells: [[7, -196.2, 5, 3912.55]] },
  { how: 'reached', shares: 13, limit: 177.1, close: 188.7, paid: 177.1, fee: 3, each: 188.51, sells: [[12, 131.15, 1, 4953.82]] },
  { how: 'reached', shares: 14, limit: 176, close: 176.3, paid: 176, fee: 3, each: 176.12, sells: [[2, -3.19, 12, 2882.24], [9, -3.85, 3, 4464.32]] },
  { how: 'reached', shares: 15, limit: 175.6, close: 193.45, paid: 175.6, fee: 3, each: 193.26, sells: [[14, 241.44, 1, 5065.64]] },
  { how: 'reached', shares: 16, limit: 174, close: 120.9, paid: 174, fee: 3, each: 120.78, sells: [[8, -430.26, 8, 3176.24]] },
  { how: 'reached', shares: 17, limit: 173.2, close: 260.15, paid: 173.2, fee: 3, each: 259.89, sells: [[5, 429.57, 12, 3349.05], [11, 948.65, 1, 6204.84]] },
  { how: 'gap', shares: 3, limit: 180, open: 171.3, close: 175.2, paid: 171.47, fee: 3, each: 175.02, sells: [[1, -0.45, 2, 4654.61]] },
  { how: 'gap', shares: 5, limit: 179, open: 166.4, close: 150.7, paid: 166.57, fee: 3, each: 150.55, sells: [[2, -36.24, 3, 4462.25]] },
  { how: 'gap', shares: 7, limit: 178.5, open: 170.2, close: 185.3, paid: 170.37, fee: 3, each: 185.11, sells: [[3, 39.93, 4, 4356.74], [2, 25.62, 2, 4723.96]] },
  { how: 'gap', shares: 9, limit: 177, open: 160.9, close: 161.3, paid: 161.06, fee: 3, each: 161.14, sells: [[8, -5.03, 1, 4833.58]] },
  { how: 'gap', shares: 12, limit: 176.4, open: 151.7, close: 140.6, paid: 151.85, fee: 3, each: 140.46, sells: [[5, -61.2, 7, 3874.1]] },
  { how: 'gap', shares: 15, limit: 175, open: 140.4, close: 190.2, paid: 140.54, fee: 3, each: 190.01, sells: [[7, 341.89, 8, 4215.97], [7, 341.89, 1, 5543.04]] },
  { how: 'gap', shares: 18, limit: 174.2, open: 130.8, close: 131.1, paid: 130.93, fee: 3, each: 130.97, sells: [[17, -5.15, 1, 4863.75]] },
  { how: 'gap', shares: 20, limit: 173, open: 125.3, close: 99.8, paid: 125.43, fee: 3, each: 99.7, sells: [[9, -235.92, 11, 3382.7]] },
  { how: 'gap', shares: 22, limit: 172.5, open: 172.45, close: 176.3, paid: 172.5, fee: 3.8, each: 176.12, sells: [[11, 34.92, 11, 3135.52]] },
  { how: 'gap', shares: 24, limit: 171, open: 110.6, close: 115.7, paid: 110.71, fee: 3, each: 115.58, sells: [[6, 25.47, 18, 3030.44], [12, 53.94, 6, 4414.4]] },
  { how: 'gap', shares: 26, limit: 170.3, open: 101.9, close: 88.4, paid: 102, fee: 3, each: 88.31, sells: [[25, -348.13, 1, 4549.75]] },
  { how: 'gap', shares: 28, limit: 169, open: 168.95, close: 172.8, paid: 169, fee: 4.73, each: 172.63, sells: [[13, 41.99, 15, 2504.46]] },
  { how: 'christmas', shares: 4, limit: 186.5, close: 190.4, paid: 186.5, fee: 3, each: 190.21, sells: [[1, -0.04, 3, 4438.21]] },
  { how: 'christmas', shares: 6, limit: 181, close: 150.3, paid: 181, fee: 3, each: 150.15, sells: [[5, -159.75, 1, 4658.75]] },
  { how: 'christmas', shares: 10, limit: 179.8, close: 188.2, paid: 179.8, fee: 3, each: 188.01, sells: [[3, 20.73, 7, 3760.03], [3, 20.73, 4, 4321.06]] },
  { how: 'christmas', shares: 20, limit: 170, close: 171.4, paid: 170, fee: 3.4, each: 171.23, sells: [[19, 16.89, 1, 4846.72]] },
  { how: 'new year', shares: 3, limit: 187.2, close: 180.7, paid: 187.2, fee: 3, each: 180.52, sells: [[2, -18.36, 1, 4793.44]] },
  { how: 'new year', shares: 8, limit: 183, close: 199.6, paid: 183, fee: 3, each: 199.4, sells: [[1, 13.02, 7, 3729.4], [6, 93.15, 1, 4922.8]] },
  { how: 'new year', shares: 12, limit: 175.4, close: 160.2, paid: 175.4, fee: 3, each: 160.04, sells: [[6, -96.66, 6, 3849.44]] },
  { how: 'new year', shares: 25, limit: 165, close: 166.8, paid: 165, fee: 4.13, each: 166.63, sells: [[24, 31.16, 1, 4865.99]] },
];
const SHORT = [{ shares: 27, limit: 186 }, { shares: 28, limit: 179 }, { shares: 30, limit: 167 }, { shares: 40, limit: 125 }, { shares: 50, limit: 100 }, { shares: 100, limit: 49.98 }];
const NEVER = [{ shares: 1, limit: 150, cash: 4847 }, { shares: 5, limit: 149.5, cash: 4249.5 }, { shares: 16, limit: 148, cash: 2629 }, { shares: 33, limit: 150.4, cash: 31.84 }];
/** The day it was placed, a day that does not reach the limit, the day that does, and the day of the sale. The exchange is shut on 25 December and 1 January. */
const WHEN: Record<Bought['how'], [string, string, string, string]> = {
  reached: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'],
  gap: ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'],
  christmas: ['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29'],
  'new year': ['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'],
};
const openMarket = (date: string, price: number, ...days: DayBar[]) => {
  at(`${date}T22:00:00Z`);
  Object.assign(market, { price, scanned: `${date}T21:30:00Z`, days: { AAPL: days } });
};

describe('fifty different practice ledgers', () => {
  it.each(BOUGHT)('$how: $shares shares at a limit of $limit, sold in parts at $close', async ({ how, shares, limit, open, close, paid, fee, each, sells }) => {
    const [ticketDay, quiet, hit, saleDay] = WHEN[how];
    const ticket = day(ticketDay, 189, 191, 187, 190);
    openMarket(ticketDay, 190, ticket);
    expect(await place({ shares, limit })).toMatchObject({ ok: true });

    const reached = open === undefined ? day(hit, limit + 3, limit + 5, limit - 2, limit + 1) : day(hit, open, open + 2, open - 3, open + 1);
    openMarket(saleDay, close, ticket, day(quiet, limit + 8, limit + 9, limit + 3, limit + 4), reached, day(saleDay, close, close + 2, close - 2));
    expect((await account()).positions).toMatchObject([{ symbol: 'AAPL', quantity: shares }]);
    expect(trades()).toMatchObject([{ entry_price: paid, fees: fee, quantity: shares }]);

    let held = shares;
    for (const [index, [quantity, made, left, cash]] of sells.entries()) {
      const request = { shares: held, quantity, price: close, selectionId: other(index + 1) };
      const answer = await sellNow(request);
      expect(answer).toMatchObject({ ok: true, shares: quantity, price: each, made });
      expect(await sellNow(request)).toEqual(answer);
      const now = await account();
      expect(now.positions).toMatchObject([{ symbol: 'AAPL', quantity: left }]);
      expect(free(now)).toBeCloseTo(cash, 2);
      expect(sold()).toHaveLength(index + 1);
      held = left;
    }
  });

  it.each(SHORT)('short of cash: $shares shares at $limit are refused and nothing is kept', async (asked) => {
    expect(await place(asked)).toMatchObject({ ok: false });
    expect(rowsOf('paper_orders')).toEqual([]);
    expect(free(await account())).toBe(5000);
  });

  it.each(NEVER)('never reached: $shares shares at $limit keep their cash back and cannot be sold', async ({ shares, limit, cash }) => {
    expect(await place({ shares, limit })).toMatchObject({ ok: true });
    openMarket('2026-12-11', 181, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY);
    const now = await account();
    expect(now.positions).toEqual([]);
    expect(free(now)).toBeCloseTo(cash, 2);
    expect(await sellNow({ shares, quantity: 0.5, price: 181, selectionId: other(1) })).toMatchObject({ ok: false });
    expect(trades()).toEqual([]);
  });

  it.each([
    ['the same request with other shares on it', { quantity: 3, selectionId: other(1) }],
    ['a new request that still counts the shares sold', { quantity: 2, selectionId: other(2) }],
    ['more shares than are left', { shares: 4, quantity: 5, selectionId: other(2) }],
    ['a price that has gone', { shares: 4, quantity: 2, price: 149, selectionId: other(2) }],
  ])('disputed: %s sells nothing more', async (_what, asked) => {
    holding();
    expect(await sellNow({ quantity: 2, selectionId: other(1) })).toMatchObject({ ok: true });
    expect(await sellNow(asked)).toMatchObject({ ok: false });
    expect(sold()).toHaveLength(1);
    expect(rowsOf('paper_positions')).toMatchObject([{ quantity: 4 }]);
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

  it('closes two pre-order fee-bearing lots once', async () => {
    buyRow(2, 160, '2026-12-08T21:50:00Z', '2026-12-08');
    expect(rowsOf('paper_positions')[0]).toMatchObject({ quantity: 8 });
    await wait({ sells: 'stop', stop: 140 });
    expect(orderRow()).toMatchObject({ quantity: 8 });
    comes(GAP);
    await account();
    const closed = sold();
    expect(closed).toHaveLength(2);
    expect(closed.reduce((n, row) => n + Number(row.quantity), 0)).toBe(8);
    expect(rowsOf('paper_positions')).toEqual([]);
    const net = closed.reduce((n, row) => n + Number(row.realised_pnl), 0);
    const order = await sale();
    expect(order.outcome).toMatchObject({ state: 'filled', made: expect.any(Number) });
    const gross = Number((order.outcome as { made: number }).made);
    expect(gross).toBeGreaterThan(net);
    await account();
    expect(sold()).toHaveLength(2);
    expect((await sale()).outcome).toMatchObject({ state: 'filled', made: gross });
    expect(sold().reduce((n, row) => n + Number(row.realised_pnl), 0)).toBe(net);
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
    const first = structuredClone(sold()[0]);
    expect(first.realised_pnl).toBe(-150.78);
    expect((await sale(ID)).outcome).toMatchObject({ state: 'filled' });
    await account(); // another request after the order has been read back
    expect(sold()).toEqual([first]); // one close and one charge, no second fee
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

  it('is set against the fund at its own open when it sells as the day opens', async () => {
    add('paper_trade_ideas', { user_id: reader, paper_trade_id: trades()[0]!.id, symbol: 'AAPL', index_symbol: 'QQQ', index_entry_price: 590 });
    await wait({ sells: 'stop', stop: 140 });
    market.days.QQQ = [day('2026-12-10', 570, 584, 566, 580)];
    comes(GAP);
    await account();
    expect(sold()).toMatchObject([{ exit_price: 125.87 }]);
    expect(rowsOf('paper_trade_ideas')).toMatchObject([{ index_entry_price: 590, index_exit_price: 570 }]);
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

describe('a whole sale kept in one save (migration 174)', () => {
  beforeEach(() => {
    db.wholeSale = true;
    holding();
  });
  /** A write to these from the app itself would be one of the older steps. */
  const noOlderSteps = () => {
    for (const step of ['paper_trades.update', 'paper_positions.delete', 'paper_positions.update', 'paper_orders.insert']) db.fail[step] = { code: '42501' };
  };
  const noStepUsed = () => expect(Object.keys(db.fail)).toHaveLength(4);

  it('sells by hand as before, and cancels the order that waited on the shares', async () => {
    buyRow(2, 160, '2026-12-08T21:50:00Z', '2026-12-08');
    await wait({ sells: 'stop', stop: 140 });
    noOlderSteps();
    expect(await sellNow({ shares: 8 })).toMatchObject({ ok: true, shares: 8, price: 149.85 });
    noStepUsed();
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(sold()).toHaveLength(2);
    expect(orderRow().status).toBe('cancelled');
    expect(rowsOf('paper_orders').filter((row) => row.reason_code === 'manual_close')).toMatchObject([{ quantity: 8, status: 'filled' }]);
  });

  it('makes the same profit as the older steps', async () => {
    expect(await sellNow()).toMatchObject({ ok: true, made: -6.9 });
  });

  it('keeps nothing when it is refused, and can be pressed again', async () => {
    const before = structuredClone(['paper_trades', 'paper_positions', 'paper_orders'].map(rowsOf));
    db.saveFails = '40001';
    expect((await sellNow()).ok).toBe(false);
    expect(['paper_trades', 'paper_positions', 'paper_orders'].map(rowsOf)).toEqual(before);
    db.saveFails = null;
    expect((await sellNow()).ok).toBe(true);
    expect(sold()).toHaveLength(1);
  });

  it('completes a waiting order with its sale, and leaves shares bought since', async () => {
    await wait({ sells: 'stop', stop: 140 });
    buyRow(2, 160, '2026-12-09T15:00:00Z', '2026-12-09');
    comes(GAP);
    noOlderSteps();
    const summary = await account();
    noStepUsed();
    expect(sold()).toMatchObject([{ quantity: 6, exit_price: 125.87, exit_time: '2026-12-10T21:00:00.000Z', exit_reason: `order:${ID}`, realised_pnl: -150.78 }]);
    expect(rowsOf('paper_positions')).toMatchObject([{ quantity: 2, average_price: 160 }]);
    expect(orderRow()).toMatchObject({ status: 'filled', filled_at: '2026-12-10T21:00:00.000Z' });
    expect(summary.waiting).toBeUndefined();
    expect(summary.finished).toEqual([{ id: ID, symbol: 'AAPL', end: 'filled', on: '2026-12-10', sells: 'stop' }]);
  });

  it('is sold once when the answer was lost', async () => {
    await wait({ sells: 'stop', stop: 140 });
    comes(GAP);
    db.saveLost = true;
    await account();
    db.saveLost = false;
    const summary = await account();
    expect(sold()).toHaveLength(1);
    expect(orderRow().status).toBe('filled');
    expect(summary.waiting).toBeUndefined();
  });

  it('finishes a sale the older steps left half saved', async () => {
    db.wholeSale = false;
    db.fail['paper_positions.delete'] = { code: '57014' };
    expect((await sellNow()).ok).toBe(false);
    expect(rowsOf('paper_positions')).toHaveLength(1);
    db.wholeSale = true;
    expect(await runPaperBotCommand('close AAPL', { source: 'none' } as unknown as AiCreds, reader, reader)).toMatchObject({ ok: true });
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(sold()).toHaveLength(1);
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

  it('does not restart with a zero sale value when a rate disappears after the account read', async () => {
    await account();
    const money = await import('../paper-money');
    const repo = await import('../paper-account-repo');
    const read = repo.getPaperAccountSummaryAuthAware;
    const rates = vi.spyOn(money, 'paperRates');
    const summary = vi.spyOn(repo, 'getPaperAccountSummaryAuthAware').mockImplementation(async (...args) => {
      const complete = await read(...args);
      rates.mockResolvedValueOnce({ perUnit: () => null, used: [] });
      return complete;
    });
    try {
      expect(await again()).toMatchObject({ ok: false });
      expect(rowsOf('paper_positions')).toHaveLength(1);
      expect(rowsOf('paper_accounts')).toHaveLength(1);
    } finally {
      summary.mockRestore();
      rates.mockRestore();
    }
    expect(await again()).toMatchObject({ ok: true });
  });

  it('leaves the account available to retry when the closing balance excludes a sale', async () => {
    await account();
    const repo = await import('../paper-account-repo');
    const read = repo.getPaperAccountSummaryAuthAware;
    const summary = vi.spyOn(repo, 'getPaperAccountSummaryAuthAware').mockImplementation(async (...args) => {
      const value = await read(...args);
      return value && !value.positions.length ? { ...value, notCounted: ['MSFT'] } : value;
    });
    try {
      expect(await again()).toMatchObject({ ok: false, changed: true });
      expect(rowsOf('paper_accounts')).toHaveLength(1);
    } finally {
      summary.mockRestore();
    }
    expect(await again()).toMatchObject({ ok: true });
    expect(rowsOf('paper_accounts')).toHaveLength(2);
  });

  it('shows the practice cash below nought and takes no new trade', async () => {
    expect((await account()).belowNought).toBe(-94.4);
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', lost: 1211.4, below: { had: 1117, lost: 1211.4, now: -94.4, currency: 'USD' } });
    expect(await shortOffer()).toMatchObject({ ok: false, reason: 'No new practice trades', belowNought: true });
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades' });
  });

  it('sets no money aside for a buy at the next open', async () => {
    await account();
    const intent = buildPaperOrderIntent({ userId: 'local', symbol: 'MSFT', side: 'buy', quantity: 1, referencePrice: 163, signalSnapshot: { symbol: 'MSFT' }, evidenceRefs: [], now: new Date() });
    const token = signClaim(claimFor(intent, reader, 'approved', false));
    const done = await runPaperBotCommand('execute', { source: 'none' } as unknown as AiCreds, reader, reader, { intent: { ...intent, status: 'approved' }, token });
    expect(done).toMatchObject({ ok: false, kind: 'below_nought', lines: ['Nothing was bought because you lost more than the cash you had, so start again first.'] });
    expect(rowsOf('paper_orders')).toEqual([]);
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

describe('two shorts at once', () => {
  const FRIDAY_EVENING = '2026-12-11T22:00:00Z';
  /** AAPL for `shares` and MSFT for `others`, both sold at US$99.90. */
  const both = async (cash: number, shares: number, others: number) => {
    shorting(cash)();
    market.days.MSFT = [OPENED];
    expect((await short({ id: other(3), symbol: 'MSFT', shares: others })).ok).toBe(true);
    expect((await short({ shares })).ok).toBe(true);
  };
  const aapl = () => trades().find((row) => row.id === ID)!;

  it('is below nought as soon as one loses more than the free cash, and can start again once the other has closed', async () => {
    // Each sets aside US$399.60 of US$850, so US$50.80 is free. AAPL loses US$488.08, and US$37.68 of it is not there.
    await both(850, 8, 8);
    until(THURSDAY_EVENING, 163, CALM, LEAP);
    market.days.MSFT = [OPENED, CALM, day('2026-12-10', 104, 110, 103, 108)];
    const first = await account();
    expect(first.shorts).toMatchObject([{ symbol: 'MSFT', setAside: 399.6 }]);
    expect(first.belowNought).toBe(-37.68);
    expect(aapl().risk_snapshot).toMatchObject({ cash_after: -37.68 });
    expect((await shortView()).outcome).toMatchObject({ state: 'closed', lost: 488.08, below: { had: 450.4, now: -37.68 } });
    // MSFT bought back at US$163.16 would lose US$512.08, and frees its US$399.60.
    const said = await ask<StartAgainOffer>({ action: 'start_again_offer' });
    expect(said).toMatchObject({ ok: true, open: ['8 MSFT short'] });
    expect(said.last.worth).toBeCloseTo(-150.16, 2);

    // The next day MSFT closes itself at its own price, for what was set aside. It did not jump, and the way out is still there.
    until(FRIDAY_EVENING, 150, CALM, LEAP, day('2026-12-11', 163, 164, 149, 150));
    market.days.MSFT = [OPENED, CALM, day('2026-12-10', 104, 110, 103, 108), { ...CLIMB, date: '2026-12-11' }];
    const then = await account();
    expect(then.shorts).toBeUndefined();
    expect(then.closedShorts).toMatchObject([{ symbol: 'MSFT', jumped: false }, { symbol: 'AAPL', jumped: true }]);
    expect(then.belowNought).toBeCloseTo(-37.68, 0);
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades' });
    expect(await ask({ action: 'start_again', account: ACCOUNT_ID })).toMatchObject({ ok: true });
    expect(rowsOf('paper_accounts')).toHaveLength(2);
    expect((await account()).belowNought).toBeUndefined();
  });

  it('keeps no cash figure while the other has a day that could not be read, so its loss counts once it is known', async () => {
    await both(1500, 20, 5);
    // AAPL leaps on Thursday. MSFT has no prices for Wednesday, so whether it closed then is not known.
    until(THURSDAY_EVENING, 163, CALM, LEAP);
    market.days.MSFT = [OPENED, LEAP];
    const first = await account();
    expect(first.shorts).toMatchObject([{ symbol: 'MSFT', notChecked: true }]);
    // US$1,500 less US$1,211.40 and the US$249.75 set aside for MSFT leaves US$38.85.
    expect(first.belowNought).toBeUndefined();
    expect(aapl()).toMatchObject({ exit_reason: 'short_closed_itself', realised_pnl: -1211.4 });
    expect(aapl().risk_snapshot).not.toHaveProperty('cash_after');
    // Wednesday's prices come in: MSFT had leapt that day and lost US$307.30, so less was left when AAPL did.
    market.days.MSFT = [OPENED, { ...LEAP, date: '2026-12-09' }, LEAP];
    const then = await account();
    expect(then.shorts).toBeUndefined();
    expect(then.belowNought).toBe(-18.7);
    expect(await offer()).toMatchObject({ ok: false, reason: 'No new practice trades' });
  });
});

describe('a short that jumps while a waiting order could not be checked', () => {
  it('keeps no cash figure, since a stop may have sold before it', async () => {
    shorting(1300)();
    market.days.MSFT = [OPENED];
    add('paper_trades', { user_id: reader, paper_account_id: ACCOUNT_ID, symbol: 'MSFT', entry_time: '2026-12-08T21:45:00Z', entry_price: 90, quantity: 2, fees: 3, signal_snapshot: { priceDay: '2026-12-08' }, risk_snapshot: {}, source_order_id: null, exit_time: null, exit_price: null, realised_pnl: null });
    add('paper_positions', { user_id: reader, paper_account_id: ACCOUNT_ID, symbol: 'MSFT', quantity: 2, average_price: 90 });
    expect(await wait({ id: other(4), symbol: 'MSFT', sells: 'stop', stop: 90 } as Wait)).toMatchObject({ ok: true });
    expect((await short({ shares: 20 })).ok).toBe(true);
    // AAPL leaps on Thursday and loses US$1,211.40 of the US$1,117 there was. MSFT has no prices for Wednesday.
    until(THURSDAY_EVENING, 163, CALM, LEAP);
    const fell = day('2026-12-10', 89, 90, 87, 88);
    market.days.MSFT = [OPENED, fell];
    const first = await account();
    expect(first.waiting).toMatchObject([{ symbol: 'MSFT', notChecked: true }]);
    const aapl = () => trades().find((row) => row.id === ID)!;
    expect(aapl()).toMatchObject({ exit_reason: 'short_closed_itself', realised_pnl: -1211.4 });
    expect(aapl().risk_snapshot).not.toHaveProperty('cash_after');
    // Wednesday comes in: the stop had sold for about US$177 that day, which covers the rest.
    market.days.MSFT = [OPENED, day('2026-12-09', 95, 96, 88, 89), fell];
    await account();
    const then = await account();
    expect(then.positions).toEqual([]);
    expect(then.belowNought).toBeUndefined();
    expect((await offer()).ok).toBe(true);
  });
});

describe('a share left both held and shorted by two tabs at once', () => {
  it('is never miscounted: its sale is refused whole until the short is bought back', async () => {
    db.wholeSale = true;
    shorting()();
    expect((await short()).ok).toBe(true);
    buyRow(6, 100, '2026-12-08T21:45:00Z', '2026-12-08');
    const before = structuredClone(['paper_trades', 'paper_positions', 'paper_orders'].map(rowsOf));
    expect((await sellNow({ price: 100 })).ok).toBe(false);
    expect(['paper_trades', 'paper_positions', 'paper_orders'].map(rowsOf)).toEqual(before);
    expect(await ask({ action: 'buy_back', id: ID, price: 100 })).toMatchObject({ ok: true, short: { outcome: { state: 'bought_back' } } });
    expect((await sellNow({ price: 100 })).ok).toBe(true);
    expect(rowsOf('paper_positions')).toEqual([]);
    expect(trades().every((row) => row.exit_time)).toBe(true);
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
