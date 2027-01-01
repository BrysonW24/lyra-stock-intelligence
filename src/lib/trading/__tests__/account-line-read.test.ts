import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  writer: null as unknown,
  account: { data: { id: 'a1', currency: 'USD' }, error: null } as { data: { id: string; currency: string } | null; error: unknown },
  rows: { data: [] as unknown[], error: null as unknown },
  closes: {} as Record<string, { dates: string[]; closes: number[] } | null>,
  splits: null as unknown,
  rate: (_symbol: string): number | null => 1,
  asked: [] as string[],
}));

vi.mock('../paper-account-repo', async (original) => ({
  ...(await original<typeof import('../paper-account-repo')>()),
  resolveWriter: async () => state.writer,
  readAccount: async () => state.account,
}));
vi.mock('../paper-money', async (original) => ({ ...(await original<typeof import('../paper-money')>()), paperRates: async () => ({ perUnit: (symbol: string) => state.rate(symbol) }) }));
vi.mock('../trade-splits-read', () => ({ readTradeSplits: async () => () => state.splits }));
vi.mock('@/lib/market/daily-closes', () => ({
  readDailyCloses: async (symbol: string, range: string) => {
    state.asked.push(`${symbol} ${range}`);
    return state.closes[symbol] ?? null;
  },
}));

import { MOST_SHARES, readAccountLine } from '../account-line-read';

const NOW = new Date('2026-12-10T22:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({ symbol: 'NVDA', quantity: 10, fees: 1, entry_time: '2026-12-07T16:00:00Z', entry_price: 100, exit_time: null, exit_price: null, realised_pnl: null, risk_snapshot: null, price_day: null, ...over });

beforeEach(() => {
  const read = { select: () => read, eq: () => read, order: async () => state.rows };
  Object.assign(state, {
    writer: { userId: 'u1', supabase: { from: () => read } },
    account: { data: { id: 'a1', currency: 'USD' }, error: null },
    rows: { data: [row()], error: null },
    closes: { NVDA: { dates: ['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'], closes: [90, 101, 103, 99, 110] } },
    splits: [],
    rate: () => 1,
    asked: [],
  });
});
afterEach(() => vi.clearAllMocks());

describe('readAccountLine', () => {
  it('gives the line, each buy, and the closes of what is held from its first buy', async () => {
    const reply = await readAccountLine(NOW);
    expect(reply?.line).toEqual({ dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'], change: [9, 29, -11, 99] });
    expect(reply?.fills).toEqual([{ kind: 'buy', symbol: 'NVDA', currency: 'USD', day: '2026-12-07', quantity: 10, price: 100 }]);
    expect(reply?.held).toEqual({ NVDA: { dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'], closes: [101, 103, 99, 110], buys: [{ day: '2026-12-07', quantity: 10, price: 100 }] } });
    expect(state.asked).toEqual(['NVDA 1y']);
  });

  it('asks for five years when the first trade is nearly a year old', async () => {
    state.rows.data = [row({ entry_time: '2025-12-15T16:00:00Z' })];
    await readAccountLine(NOW);
    expect(state.asked).toEqual(['NVDA 5y']);
  });

  it('draws no line, and names the share, when one share\'s prices were not read; the others keep theirs', async () => {
    state.rows.data = [row(), row({ symbol: 'AMD' })];
    const reply = await readAccountLine(NOW);
    expect(reply).toMatchObject({ line: null, why: 'prices', names: ['AMD'] });
    expect(Object.keys(reply!.held)).toEqual(['NVDA']);
  });

  it('draws no line when a split or an exchange rate is not known', async () => {
    state.splits = null;
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'splits', names: ['NVDA'], held: {} });
    state.splits = [];
    state.rate = () => null;
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'rates', names: ['NVDA'] });
  });

  it('counts a sale at what it made', async () => {
    state.rows.data = [row({ exit_time: '2026-12-09T17:00:00Z', exit_price: 98, realised_pnl: -22 })];
    const reply = await readAccountLine(NOW);
    expect(reply?.line?.change).toEqual([9, 29, -22, -22]);
    expect(reply?.fills.map(({ kind, day, quantity, price }) => [kind, day, quantity, price])).toEqual([['buy', '2026-12-07', 10, 100], ['sell', '2026-12-09', 10, 98]]);
    expect(reply?.held).toEqual({});
  });

  it('says an account is new with under two days of closes', async () => {
    state.closes.NVDA = { dates: ['2026-12-04', '2026-12-07'], closes: [90, 101] };
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'new' });
  });

  it('reads no prices for a visitor, an account with no trades, or one with too many shares', async () => {
    state.writer = null;
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'none' });
    state.writer = { userId: 'u1', supabase: { from: () => ({ select: () => ({ eq: () => ({ order: async () => state.rows }) }) }) } };
    state.rows.data = [];
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'none' });
    state.rows.data = Array.from({ length: MOST_SHARES + 1 }, (_, place) => row({ symbol: `S${place}` }));
    expect(await readAccountLine(NOW)).toMatchObject({ line: null, why: 'many' });
    expect(state.asked).toEqual([]);
  });

  it('is null, never an empty account, when the account or its trades could not be read', async () => {
    state.rows = { data: [], error: { message: 'down' } };
    expect(await readAccountLine(NOW)).toBeNull();
    state.account = { data: null, error: { message: 'down' } };
    expect(await readAccountLine(NOW)).toBeNull();
    state.writer = 'not_saved';
    expect(await readAccountLine(NOW)).toBeNull();
  });
});
