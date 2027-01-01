/** Removing a saved sale and then importing again, through the real import: what comes back, once each, and whose. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type ImportArgs = { p_holdings: Row[] } | { p_seen: string[]; p_undo: string[]; p_rows: Row[] };
const db = vi.hoisted(() => ({ sold: [] as Record<string, unknown>[], positions: [] as Record<string, unknown>[], user: 'me', fail: {} as Record<string, unknown> }));

vi.mock('@/lib/supabase/ticker', () => ({ ensureTickerExists: async (symbol: string) => ({ ok: true, symbol }) }));
vi.mock('@/lib/supabase/server', () => {
  /** `sold_lots` with its own rules: a person reaches only their rows, and one live row for each piece of a sale. */
  const key = (row: Row) => JSON.stringify([row.user_id, row.trade_number ?? row.fingerprint, row.trade_number !== null, row.piece]);
  const sold = () => {
    const tests: ((row: Row) => boolean)[] = [(row) => row.user_id === db.user];
    const matching = () => db.sold.filter((row) => tests.every((test) => test(row)));
    const where = (test: (row: Row) => boolean) => (tests.push(test), query);
    let patch: Row = {};
    const query = {
      select: () => query,
      order: () => query,
      eq: (column: string, value: unknown) => where((row) => row[column] === value),
      is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
      in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
      range: async (from: number, to: number) => ({ data: matching().slice(from, to + 1).map((row) => ({ ...row })), error: null }),
      update: (values: Row) => ((patch = values), query),
      insert: async (rows: Row[]) => {
        const live = new Set(db.sold.filter((row) => !row.undone_at).map(key));
        if (rows.some((row) => live.has(key(row)))) return { error: { code: '23505' } };
        const created_at = new Date().toISOString();
        db.sold.push(...rows.map((row, n) => ({ id: `00000000-0000-4000-8000-${String(db.sold.length + n).padStart(12, '0')}`, created_at, undone_at: null, ...row })));
        return { error: null };
      },
      then: (done: (value: unknown) => unknown) => {
        const rows = matching();
        const rest = new Set(db.sold.filter((row) => !row.undone_at && !rows.includes(row)).map(key));
        const refused = patch.undone_at === null && rows.some((row) => rest.has(key(row)));
        if (!refused) for (const row of rows) Object.assign(row, patch);
        return Promise.resolve({ data: null, error: refused ? { code: '23505' } : null }).then(done);
      },
    };
    return query;
  };
  const positions = {
    select: () => ({ eq: async () => ({ data: db.positions, error: null }) }),
    insert: (row: Row) => ({ select: () => ({ single: async () => (db.positions.push({ id: `h${db.positions.length}`, ...row }), { data: db.positions.at(-1), error: null }) }) }),
  };
  const fakeRpc = async (name: string, args: ImportArgs, who: string) => {
    if (name === 'add_holdings_if_absent' && 'p_holdings' in args) {
      const input: Row[] = args.p_holdings;
      const fresh = [...new Set(input.map((row) => String(row.symbol)))].filter((symbol) =>
        !db.positions.some((row) => row.user_id === who && row.symbol === symbol && row.is_active !== false));
      const rows = input.filter((row) => fresh.includes(String(row.symbol)));
      db.positions.push(...rows.map((row) => ({ id: `h${db.positions.length}`, ...row, user_id: who, is_active: true })));
      return { data: { added: fresh, already_held: [...new Set(input.map((row) => String(row.symbol)))].filter((s) => !fresh.includes(s)), inserted: rows.length }, error: null };
    }
    if (name === 'save_imported_sales' && 'p_rows' in args) {
      const seen: string[] = args.p_seen, undo: string[] = args.p_undo, rows: Row[] = args.p_rows;
      const activeIds = db.sold.filter(row => row.user_id === who && !row.undone_at).map(row => String(row.id)).sort();
      if (JSON.stringify(activeIds) !== JSON.stringify([...seen].sort())) return { data: null, error: { code: '40001' } };
      const before = db.sold.map((row) => ({ ...row }));
      if (db.fail?.update && undo.length) return { data: null, error: db.fail.update };
      for (const row of db.sold) if (row.user_id === who && undo.includes(String(row.id))) row.undone_at = new Date().toISOString();
      const key = (row: Row) => JSON.stringify([row.user_id, row.trade_number ?? row.fingerprint, row.trade_number !== null, row.piece]);
      const live = new Set(db.sold.filter((row) => !row.undone_at).map(key));
      if (db.fail?.insert || rows.some((row) => live.has(key({ ...row, user_id: who })))) {
        db.sold = before;
        return { data: null, error: db.fail?.insert ?? { code: '23505' } };
      }
      db.sold.push(...rows.map((row, n) => ({ id: `00000000-0000-4000-8000-${String(db.sold.length + n).padStart(12, '0')}`, created_at: new Date().toISOString(), undone_at: null, ...row, user_id: who })));
      return { data: rows.length, error: null };
    }
    return { data: null, error: { code: '42883' } };
  };
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: db.user } } }) },
      rpc: async (name: string, args: ImportArgs) => fakeRpc(name, args, db.user),
      from: (table: string) => (table === 'sold_lots' ? sold() : positions),
    }),
  };
});

import { parseBrokerCsv } from '@/lib/portfolio-import/parse';
import { soldLots } from '@/lib/true-return/sold-lots';
import { POST as importFile } from '../../import/route';
import { DELETE, GET, POST } from '../route';

const FILE = ['ZZA.AX,2025-02-03,Buy,10,100', 'ZZA.AX,2025-03-05,Buy,20,120', 'ZZA.AX,2026-05-04,Sell,12,150', 'ZZA.AX,2026-06-01,Sell,8,160'];
/** The same trades from further back, so an earlier purchase is found for both sales. */
const LONGER = ['ZZA.AX,2023-01-10,Buy,15,80', ...FILE];

const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never;
let at = 0;
/** A minute apart, as a person's own presses would be. */
const later = () => vi.setSystemTime(Date.UTC(2026, 11, 25, 3, (at += 1)));
const save = async (rows: string[]) => {
  later();
  const read = parseBrokerCsv(['Symbol,Trade Date,Side,Quantity,Price', ...rows].join('\n'));
  if (!read.ok) throw new Error(read.error);
  return (await (await importFile(post({ holdings: [{ symbol: 'ZZA.AX', quantity: 10, averageBuyPrice: 120, brokerageFee: 0, purchaseDate: '2025-03-05' }], sales: soldLots(read.sales) }))).json()).sales;
};
const list = async () => (await (await GET()).json()).sales as { id: string; soldOn: string; shares: number }[];
const remove = async (id: string) => {
  later();
  return (await DELETE(post({ ids: [id] }))).json();
};
const putBack = async (removedAt: string) => {
  later();
  const response = await POST(post({ removedAt }));
  return { status: response.status, body: await response.json() };
};
/** What the live rows say, without the ids and times each save gives them. */
const kept = () => db.sold.filter((row) => !row.undone_at).map(({ sold_on, bought_on, quantity, cost, proceeds }) => JSON.stringify([sold_on, bought_on, quantity, cost, proceeds])).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at = 0;
  Object.assign(db, { sold: [], positions: [], user: 'me', fail: {} });
});

describe('a removed sale', () => {
  it('leaves the other sale and the holdings exactly as they were, and the same file brings it back exactly', async () => {
    await save(FILE);
    const before = kept();
    const holdings = JSON.stringify(db.positions);
    const [june, may] = await list();
    expect([june!.soldOn, may!.soldOn]).toEqual(['2026-06-01', '2026-05-04']);
    await remove(may!.id);
    expect(kept()).toEqual(before.filter((row) => row.includes('2026-06-01')));
    expect(JSON.stringify(db.positions)).toBe(holdings);
    expect(await save(FILE)).toMatchObject({ added: 1, already: 1, lost: [] });
    expect(kept()).toEqual(before);
  });

  it('comes back once from a longer file, which also corrects the sale that stayed', async () => {
    await save(FILE);
    const [, may] = await list();
    await remove(may!.id);
    expect(await save(LONGER)).toMatchObject({ lost: [] });
    const after = kept();
    expect((await list()).map(({ soldOn, shares }) => [soldOn, shares])).toEqual([['2026-06-01', 8], ['2026-05-04', 12]]);
    // As if nothing had ever been removed.
    db.sold = [];
    await save(LONGER);
    expect(after).toEqual(kept());
  });

  it('is put back alone, never with the rows a longer file replaced', async () => {
    await save(FILE);
    await save(LONGER);
    const before = kept();
    const replaced = db.sold.filter((row) => row.undone_at).length;
    expect(replaced).toBeGreaterThan(0);
    const [june] = await list();
    const { removedAt } = await remove(june!.id);
    expect((await putBack(removedAt)).status).toBe(200);
    expect(kept()).toEqual(before);
    expect(db.sold.filter((row) => row.undone_at)).toHaveLength(replaced);
  });

  it('cannot be put back over the same file imported since', async () => {
    await save(FILE);
    const { removedAt } = await remove((await list())[0]!.id);
    await save(FILE);
    const before = kept();
    expect(await putBack(removedAt)).toEqual({ status: 409, body: { ok: false, why: 'newer' } });
    expect(kept()).toEqual(before);
  });
});

it('one person cannot see, remove or put back another\'s, even with their ids and the time of their removal', async () => {
  await save(FILE);
  const [june, may] = await list();
  const { removedAt } = await remove(june!.id);
  const before = JSON.stringify(db.sold);
  db.user = 'someone';
  expect(await list()).toEqual([]);
  expect(await remove(may!.id)).toEqual({ ok: false, why: 'gone' });
  expect((await putBack(removedAt)).status).toBe(500);
  expect(JSON.stringify(db.sold)).toBe(before);
});
