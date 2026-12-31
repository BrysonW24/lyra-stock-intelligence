/**
 * Twenty made-up portfolios, each followed the whole way: its broker file is read, saved with the reply lost, sent
 * again, opened again, corrected by a fuller file and sent once more. Two accounts hold ten each, with the same names
 * and the same trade numbers, so anything that leaks between accounts shows up here.
 *
 * Each is then opened as the app opens it, and added up with a cash balance saved, a saved 0 and none, in Australian
 * dollars at the day's rate.
 *
 * Every figure expected is worked by hand from the trades beside it. The database functions are stood in for as
 * migration 164 writes them; the functions themselves are proven against Postgres by scripts/saves-in-one-step.sql.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
interface Query extends PromiseLike<{ data: Row[]; error: null }> {
  select(): Query;
  eq(column: string, value: unknown): Query;
  is(column: string, value: unknown): Query;
  order(): Query;
  range(from: number, to: number): Promise<{ data: Row[]; error: null }>;
}
interface Args { p_symbol?: string; p_seen?: unknown[]; p_undo?: string[]; p_rows?: Row[]; p_holdings?: Row[] }
const db = vi.hoisted(() => ({
  who: 'account-a',
  made: 0,
  lots: [] as Record<string, unknown>[],
  sold: [] as Record<string, unknown>[],
  /** The save goes through and its answer does not come back. */
  loseReplies: false,
  /** The cash balance saved with the account; null is none saved. */
  cash: null as number | null,
  /** Australian dollars for one US dollar, and the day it is from. Null is a rate that could not be read. */
  rate: null as { rate: number; session: string } | null,
  /** The price of each share today, in its own currency. */
  prices: { 'CBA.AX': 130, 'BHP.AX': 45, 'WES.AX': 80, MSFT: 450, AAPL: 200 } as Record<string, number>,
}));

vi.mock('@/lib/market/quote', () => ({
  lookupMarketQuote: async (symbol: string) => ({ valid: true, symbol, price: db.prices[symbol], currency: symbol.endsWith('.AX') ? 'AUD' : 'USD', sessionDate: '2026-12-30', source: 'Yahoo' }),
}));
vi.mock('@/lib/market/corporate-actions', () => ({
  readActions: async () => ({ splits: [], dividends: [] }),
  readHoldingActions: async (symbols: string[]) => Object.fromEntries(symbols.map((symbol) => [symbol, { splits: [], dividends: [], closes: {} }])),
}));
vi.mock('@/lib/market/aud-per-usd-read', () => ({ latestAudPerUsd: async () => db.rate }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => null }));
vi.mock('@/lib/supabase/ticker', () => ({ ensureTickerExists: async (symbol: string) => ({ ok: true, symbol }) }));
vi.mock('@/lib/supabase/server', () => {
  const nextId = () => `row-${String(++db.made).padStart(5, '0')}`;
  const refused = (code: string) => ({ data: null, error: { code } });
  /** Reads see the signed-in account's rows and no others, as row security has it. */
  const read = (table: 'lots' | 'sold'): Query => {
    const tests: ((row: Row) => boolean)[] = [(row) => row.user_id === db.who];
    const rows = () => db[table].filter((row) => tests.every((test) => test(row))).map((row) => ({ ...row }));
    const query: Query = {
      select: () => query,
      eq: (column: string, value: unknown) => (tests.push((row) => row[column] === value), query),
      is: (column: string, value: unknown) => (tests.push((row) => (row[column] ?? null) === value), query),
      order: () => query,
      range: async (from: number, to: number) => ({ data: rows().slice(from, to + 1), error: null }),
      then: (done, fail) => Promise.resolve({ data: rows(), error: null }).then(done, fail),
    };
    return query;
  };
  /** Every other table the app reads. Only the account's own money has a row; a write to any of them has no method here, so it fails. */
  const readOther = (table: string) => {
    const rows = table === 'operator_profiles' ? [{ user_id: db.who, cash_available: db.cash }] : table === 'profiles' ? [{ id: db.who, base_currency: 'AUD' }] : [];
    const query: Record<string, unknown> = {
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
    };
    for (const method of ['select', 'eq', 'in', 'is', 'not', 'or', 'gte', 'order', 'limit', 'range']) query[method] = () => query;
    return query;
  };
  const currencyOf = (symbol: string) => (symbol.endsWith('.AX') ? 'AUD' : 'USD');
  const run = (name: string, args: Args) => {
    const mine = db.lots.filter((row) => row.user_id === db.who);
    if (name === 'add_holdings_if_absent') {
      const sent = args.p_holdings ?? [];
      const names = [...new Set(sent.map((row) => String(row.symbol)))];
      const held = names.filter((symbol) => mine.some((row) => row.symbol === symbol && row.is_active));
      const fresh = sent.filter((row) => !held.includes(String(row.symbol)));
      db.lots.push(...fresh.map((row) => ({ ...row, id: nextId(), user_id: db.who, currency: currencyOf(String(row.symbol)), is_active: true })));
      return { data: { added: names.filter((symbol) => !held.includes(symbol)), already_held: held, inserted: fresh.length }, error: null };
    }
    if (name === 'replace_imported_holding') {
      const stored = mine.filter((row) => row.symbol === args.p_symbol);
      const seen = new Map((args.p_seen as Row[]).map((row) => [row.id, row]));
      if (seen.size !== stored.length || stored.some((row) => (['quantity', 'average_buy_price', 'is_active'] as const).some((column) => seen.get(row.id)?.[column] !== row[column]))) return refused('40001');
      const kept = new Set((args.p_rows ?? []).map((row) => row.id));
      for (const row of stored) if (!kept.has(row.id)) row.is_active = false;
      for (const row of args.p_rows ?? []) {
        const old = stored.find(({ id }) => id === row.id);
        if (old) Object.assign(old, row, { is_active: true });
        else db.lots.push({ ...row, id: nextId(), user_id: db.who, symbol: args.p_symbol, currency: currencyOf(String(args.p_symbol)), is_active: true });
      }
      return { data: args.p_rows?.length, error: null };
    }
    if (name === 'save_imported_sales') {
      const live = db.sold.filter((row) => row.user_id === db.who && !row.undone_at);
      if (JSON.stringify(live.map(({ id }) => id).sort()) !== JSON.stringify([...(args.p_seen ?? [])].sort())) return refused('40001');
      for (const row of live) if (args.p_undo?.includes(String(row.id))) row.undone_at = '2026-12-31T00:00:00Z';
      db.sold.push(...(args.p_rows ?? []).map((row) => ({ ...row, id: nextId(), user_id: db.who, undone_at: null })));
      return { data: args.p_rows?.length, error: null };
    }
    return refused('PGRST202');
  };
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: db.who } } }) },
      from: (table: string) => (table === 'sold_lots' ? read('sold') : table === 'portfolio_positions' ? read('lots') : readOther(table)),
      rpc: async (name: string, args: Args) => {
        // What crosses the wire is a copy, so nothing here shares an object with the page.
        const answer = run(name, structuredClone(args));
        if (db.loseReplies) throw new TypeError('fetch failed');
        return answer;
      },
    }),
  };
});

import { getDashboardData } from '@/lib/data';
import { goalNow } from '@/lib/goal-now';
import { parseBrokerFiles, splitCsv } from '@/lib/portfolio-import/parse';
import { soldLots } from '@/lib/true-return/sold-lots';
import { POST } from '../route';

/** One trade: its number, day, side, code, shares, price and brokerage. */
type Trade = [id: string, day: string, side: 'B' | 'S', code: string, shares: number, price: number, fee: number];
type Lot = [symbol: string, shares: number, price: number, fee: number, bought: string];
/** What is kept of a sale: the shares, what they cost with their brokerage (null when the file has no purchase) and what they brought in after it. */
type Sold = [symbol: string, shares: number, cost: number | null, proceeds: number];
interface Portfolio {
  name: string;
  currency?: 'USD';
  /** The file sent first, and what is held and sold after it. */
  first: Trade[];
  held: Lot[];
  sold: Sold[];
  /** A fuller file later: the trades it adds, and what is held and sold then. */
  later?: { trades: Trade[]; held: Lot[]; sold: Sold[] };
  /** What is held in the end, at today's prices, in the currency it trades in. */
  worth: number;
}

/** Ten portfolios, for an account that trades `k` times the shares. Brokerage is a flat amount, so it does not grow with `k`. */
const portfolios = (k: number): Portfolio[] => [
  { name: 'one purchase', first: [['1001', '2025-01-10', 'B', 'CBA', 10 * k, 100, 10]],
    held: [['CBA.AX', 10 * k, 100, 10, '2025-01-10']], sold: [], worth: 1300 * k },
  { name: 'two purchases of one share', first: [['1002', '2025-02-03', 'B', 'BHP', 10 * k, 40, 10], ['1003', '2025-03-03', 'B', 'BHP', 20 * k, 45, 12]],
    held: [['BHP.AX', 10 * k, 40, 10, '2025-02-03'], ['BHP.AX', 20 * k, 45, 12, '2025-03-03']], sold: [], worth: 1350 * k },
  // 40 of 100 sold: 60 left with 60/100 of the $20, and 40/100 of it in the cost of the sale.
  { name: 'part of a purchase sold', first: [['1004', '2025-01-15', 'B', 'WES', 100 * k, 50, 20], ['1005', '2025-06-16', 'S', 'WES', 40 * k, 60, 10]],
    held: [['WES.AX', 60 * k, 50, 12, '2025-01-15']], sold: [['WES.AX', 40 * k, 2000 * k + 8, 2400 * k - 10]], worth: 4800 * k },
  // 15 sold off the oldest first: all 10 of the first and 5 of the second, the sale's $15 shared 10 to 5.
  { name: 'a sale across two purchases', first: [['1006', '2025-01-20', 'B', 'CBA', 10 * k, 100, 10], ['1007', '2025-02-20', 'B', 'CBA', 10 * k, 120, 10], ['1008', '2025-08-20', 'S', 'CBA', 15 * k, 150, 15]],
    held: [['CBA.AX', 5 * k, 120, 5, '2025-02-20']], sold: [['CBA.AX', 10 * k, 1000 * k + 10, 1500 * k - 10], ['CBA.AX', 5 * k, 600 * k + 5, 750 * k - 5]], worth: 650 * k },
  { name: 'everything sold', first: [['1009', '2025-02-10', 'B', 'BHP', 10 * k, 40, 10], ['1010', '2025-05-12', 'S', 'BHP', 10 * k, 50, 10]],
    held: [], sold: [['BHP.AX', 10 * k, 400 * k + 10, 500 * k - 10]], worth: 0 },
  // The first file starts after WES was bought, so its sale is kept with no cost until the fuller file shows it.
  { name: 'a file that starts part way through', first: [['1011', '2025-04-14', 'B', 'CBA', 5 * k, 100, 5], ['1012', '2025-06-12', 'S', 'WES', 20 * k, 75, 10]],
    held: [['CBA.AX', 5 * k, 100, 5, '2025-04-14']], sold: [['WES.AX', 20 * k, null, 1500 * k - 10]],
    later: { trades: [['1013', '2025-03-10', 'B', 'WES', 20 * k, 70, 10]], held: [['CBA.AX', 5 * k, 100, 5, '2025-04-14']], sold: [['WES.AX', 20 * k, 1400 * k + 10, 1500 * k - 10]] }, worth: 650 * k },
  { name: 'a purchase added later', first: [['1014', '2025-01-10', 'B', 'CBA', 10 * k, 100, 10]],
    held: [['CBA.AX', 10 * k, 100, 10, '2025-01-10']], sold: [],
    later: { trades: [['1015', '2025-07-10', 'B', 'CBA', 5 * k, 110, 5]], held: [['CBA.AX', 10 * k, 100, 10, '2025-01-10'], ['CBA.AX', 5 * k, 110, 5, '2025-07-10']], sold: [] }, worth: 1950 * k },
  { name: 'a sale added later', first: [['1016', '2025-02-03', 'B', 'BHP', 100 * k, 40, 20]],
    held: [['BHP.AX', 100 * k, 40, 20, '2025-02-03']], sold: [],
    later: { trades: [['1017', '2025-09-10', 'S', 'BHP', 50 * k, 45, 10]], held: [['BHP.AX', 50 * k, 40, 10, '2025-02-03']], sold: [['BHP.AX', 50 * k, 2000 * k + 10, 2250 * k - 10]] }, worth: 2250 * k },
  { name: 'three shares', first: [['1018', '2025-01-10', 'B', 'CBA', 3 * k, 101.5, 10], ['1019', '2025-01-13', 'B', 'BHP', 7 * k, 41.25, 9.5], ['1020', '2025-01-14', 'B', 'WES', 11 * k, 71, 0]],
    held: [['CBA.AX', 3 * k, 101.5, 10, '2025-01-10'], ['BHP.AX', 7 * k, 41.25, 9.5, '2025-01-13'], ['WES.AX', 11 * k, 71, 0, '2025-01-14']], sold: [], worth: 1585 * k },
  // US dollars, from another broker: 4 of 10 sold, so 6 are left with 6/10 of the $1.
  { name: 'US dollars', currency: 'USD', first: [['1021', '2025-01-10', 'B', 'MSFT', 10 * k, 400, 1], ['1022', '2025-02-10', 'B', 'AAPL', 5 * k, 180, 1], ['1023', '2025-06-10', 'S', 'MSFT', 4 * k, 450, 1]],
    held: [['MSFT', 6 * k, 400, 0.6, '2025-01-10'], ['AAPL', 5 * k, 180, 1, '2025-02-10']], sold: [['MSFT', 4 * k, 1600 * k + 0.4, 1800 * k - 1]], worth: 3700 * k },
];

/** The trades as the broker's own export has them, in the columns of the samples in tests/fixtures/broker-samples. */
function fileOf(trades: Trade[], currency?: 'USD') {
  const auDay = (day: string) => day.split('-').reverse().join('/');
  const text = currency
    ? ['"ClientAccountID","CurrencyPrimary","AssetClass","Symbol","Conid","DateTime","Exchange","Buy/Sell","Quantity","TradePrice","IBCommission","IBCommissionCurrency","IBExecID","OrderReference","LevelOfDetail"',
      ...trades.map(([id, day, side, code, shares, price, fee]) => `"U0000000","USD","STK","${code}","1","${day.replaceAll('-', '')};103000","NASDAQ","${side === 'B' ? 'BUY' : 'SELL'}","${side === 'B' ? shares : -shares}","${price}","${-fee}","USD","${id}","","EXECUTION"`)]
    : ['Confirmation Number,Order Number,Trade Date,Buy/ Sell,Security,Units,Average Price ($),Brokerage (inc GST.),Net Proceeds ($),Settlement Date,Confirmation Status',
      ...trades.map(([id, day, side, code, shares, price, fee]) => `${id},N${id},${auDay(day)},${side},${code},${shares},${price},${fee},${shares * price + (side === 'B' ? fee : -fee)},${auDay(day)},Confirmed`)];
  const result = parseBrokerFiles([{ name: 'trades.csv', sources: [{ lines: splitCsv(text.join('\n')) }] }]);
  if (!result.ok) throw new Error(result.error);
  return result;
}

/** What the import screen sends for a file, and the account's answer. */
async function send(trades: Trade[], currency?: 'USD', replace: string[] = []) {
  const { rows, sales, salesWithNoPurchase } = fileOf(trades, currency);
  const lots = soldLots(sales, salesWithNoPurchase);
  const request = new Request('http://x/api/portfolio/import', { method: 'POST', body: JSON.stringify({ holdings: rows, ifHeld: 'skip', replace, ...(lots.length ? { sales: lots } : {}) }) });
  return (await POST(request as never)).json();
}

const byText = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b));
const cents = (value: unknown) => (value === null ? null : Math.round(Number(value) * 100) / 100);
/** The account opened again: what it holds and what it has sold, read back from what was saved. */
function reopened(who: string) {
  const mine = (rows: Row[]) => rows.filter((row) => row.user_id === who);
  return {
    held: mine(db.lots).filter((row) => row.is_active).map((row) => [row.symbol, row.quantity, row.average_buy_price, cents(row.brokerage_fee), row.purchase_date]).sort(byText),
    sold: mine(db.sold).filter((row) => !row.undone_at).map((row) => [row.symbol, row.quantity, cents(row.cost), cents(row.proceeds)]).sort(byText),
  };
}
const expected = (held: Lot[], sold: Sold[]) => ({ held: [...held].sort(byText), sold: [...sold].sort(byText) });
const names = (lots: Array<[string, ...unknown[]]>) => [...new Set(lots.map(([symbol]) => symbol))].sort();

beforeEach(() => {
  Object.assign(db, { who: 'account-a', made: 0, lots: [], sold: [], loseReplies: false, cash: null, rate: { rate: 1.6, session: '2026-12-30' } });
});

const accounts = [['account-a', portfolios(1)], ['account-b', portfolios(3)]] as const;
const twenty = accounts.flatMap(([who, all]) => all.map((portfolio) => ({ who, other: who === 'account-a' ? 'account-b' : 'account-a', portfolio })));

describe('twenty portfolios, saved with the reply lost, sent again and opened again', () => {
  it('is twenty, ten in each account', () => expect(twenty).toHaveLength(20));

  it.each(twenty)('$portfolio.name, in $who', async ({ who, other, portfolio: { first, currency, held, sold, later } }) => {
    // The other account already holds and has sold the same names, under the same trade numbers.
    db.who = other;
    await send([['1000', '2025-01-02', 'B', 'CBA', 2, 90, 5], ...first.filter(([, , , code]) => code !== 'CBA')], currency);
    const theirs = JSON.stringify([db.lots, db.sold]);
    const untouched = () => expect(JSON.stringify([db.lots.filter((row) => row.user_id === other), db.sold.filter((row) => row.user_id === other)])).toBe(theirs);

    db.who = who;
    db.loseReplies = true;
    const lost = await send(first, currency);
    // It went through, and the reader is told to look: never that it was saved, and never that it was not.
    expect(lost.checkHoldings ?? []).toEqual([...new Set(held.map(([symbol]) => symbol))]);
    expect(lost.added).toBe(0);
    expect(lost.sales?.uncertain ?? []).toEqual(names(sold));
    expect(reopened(who)).toEqual(expected(held, sold));

    db.loseReplies = false;
    const again = await send(first, currency);
    expect(again).toMatchObject({ ok: true, added: 0, failed: [] });
    expect([...again.held].sort()).toEqual(names(held));
    expect(reopened(who)).toEqual(expected(held, sold));
    untouched();

    if (!later) return;
    const all = [...first, ...later.trades];
    // Without the reader's word for it, a name already held stays as it was.
    await send(all, currency);
    expect(reopened(who).held).toEqual(expected(held, []).held);
    // With it, the fuller file's figures take its place, and sending that again changes nothing.
    for (let time = 0; time < 2; time += 1) {
      expect((await send(all, currency, names(later.held))).failed).toEqual([]);
      expect(reopened(who)).toEqual(expected(later.held, later.sold));
    }
    // Nothing is ever deleted: what a correction replaced is switched off and kept.
    expect(db.lots.filter((row) => row.user_id === who).length).toBeGreaterThanOrEqual(held.length);
    untouched();
  });
});

/** The account opened as the app opens it, and what it adds up to. */
async function total() {
  const data = await getDashboardData();
  expect(data.unavailable).toBeUndefined();
  const now = goalNow(data.portfolio, data, data.fx);
  return { ...now, amount: cents(now.amount) };
}

describe('twenty portfolios, added up with the cash saved beside them', () => {
  it.each(twenty)('$portfolio.name, in $who', async ({ who, other, portfolio: { first, currency, later, worth } }) => {
    // The other account's shares are in none of these totals.
    db.who = other;
    await send([['1000', '2025-01-02', 'B', 'CBA', 2, 90, 5]]);
    db.who = who;
    db.cash = 2500;
    await send([...first, ...(later?.trades ?? [])], currency);

    // A file brings in shares and sales and leaves the saved cash as it was. US$1 is A$1.60.
    expect(await total()).toMatchObject({ amount: cents((currency ? worth * 1.6 : worth) + 2500), currency: 'AUD', empty: false, cashUnknown: false, whole: true });

    // With no Australian dollars in the account, the total stays in the currency the shares are in.
    const shares = { amount: worth, currency: currency ?? 'AUD', empty: worth === 0, whole: true };
    db.cash = 0;
    expect(await total()).toMatchObject({ ...shares, cashUnknown: false });
    // None saved is not a 0: with shares held, the amount is said to be shares alone.
    db.cash = null;
    expect(await total()).toMatchObject({ ...shares, cashUnknown: worth > 0 });
  });
});

describe('one account with Australian and US shares and cash', () => {
  const three = portfolios(1).find(({ name }) => name === 'three shares')!;
  const us = portfolios(1).find(({ name }) => name === 'US dollars')!;
  beforeEach(async () => {
    db.cash = 2500;
    await send(three.first);
    await send(us.first, 'USD');
  });

  it('has one total in Australian dollars, and says the rate and its day', async () => {
    // A$1,585 of Australian shares, US$3,700 at 1.60 which is A$5,920, and A$2,500 of cash.
    const now = await total();
    expect(now).toMatchObject({ amount: 10_005, currency: 'AUD', whole: true });
    expect(now.note).toContain('US$3,700.00 converted at 1.6000 AUD per USD (30 Dec');
  });

  it('leaves the US shares out, and says so, when no rate could be read', async () => {
    db.rate = null;
    const now = await total();
    expect(now).toMatchObject({ amount: 4085, currency: 'AUD', whole: false });
    expect(now.note).toMatch(/Not in this total: US\$3,700\.00 in USD \(no exchange rate applied\)/);
  });
});
