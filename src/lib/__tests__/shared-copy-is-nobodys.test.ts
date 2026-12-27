/**
 * The scan and its prices are kept ready for every reader. Nothing in that copy may be one person's: not a holding, a
 * watched name, a note, a goal, their account, nor a company they added by hand. Each reader still sees their own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Call } from './fake-supabase';

const host = vi.hoisted(() => ({ copies: new Map<string, { body: string; at: number }>(), behind: [] as Promise<unknown>[] }));
vi.mock('next/cache', () => ({
  unstable_cache: (work: () => Promise<unknown>, parts: string[], { revalidate }: { revalidate: number }) => async () => {
    const key = parts.join();
    const save = (value: unknown) => {
      host.copies.set(key, { body: JSON.stringify(value), at: Date.now() });
      return value;
    };
    const found = host.copies.get(key);
    if (!found) return save(await work());
    if (Date.now() - found.at > revalidate * 1000) host.behind.push(work().then(save).catch(() => undefined));
    return JSON.parse(found.body) as unknown;
  },
}));
vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

const reader = vi.hoisted(() => ({ id: null as string | null }));
const db = vi.hoisted(() => ({ own: null as unknown, open: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ ...(db.own as object), auth: { getUser: async () => ({ data: { user: reader.id ? { id: reader.id, email: `${reader.id}@example.test` } : null }, error: null }) } }),
  createSupabasePublicClient: () => db.open,
  getSessionUser: async () => (reader.id ? { id: reader.id } : null),
}));
const prices = vi.hoisted(() => ({ asked: [] as string[][], failed: new Set<string>(), close: 100 }));
vi.mock('@/lib/live-signals', () => ({
  applyLiveSignals: async (signals: { symbol: string }[]) => {
    prices.asked.push(signals.map((row) => row.symbol));
    return signals.map((row) => (prices.failed.has(row.symbol) ? row : { ...row, close: prices.close, scoredOn: 'daily', lastUpdated: new Date().toISOString() }));
  },
}));
vi.mock('@/lib/market/quote', () => ({ lookupMarketQuote: async () => ({ valid: true, price: 5, currency: 'AUD' }) }));
vi.mock('@/lib/market/corporate-actions', () => ({ readHoldingActions: async () => ({}), readActions: async () => ({ splits: [] }) }));
vi.mock('@/lib/market/aud-per-usd-read', () => ({ latestAudPerUsd: async () => null }));

const START = Date.parse('2026-12-28T01:00:00Z');
const later = (seconds: number) => vi.setSystemTime(START + seconds * 1000);
const signal = (symbol: string) => ({ symbol, timeframe: '1h', candle_time: new Date(START).toISOString(), created_at: new Date(START).toISOString(), signal_score: 61, signal_status: 'neutral', raw_payload: { close: 90 } });
const listed = (symbol: string) => ({ symbol, company_name: `${symbol} Inc`, category: 'ai', is_active: true, scan_enabled: true, scan_timeframe: '1h', stock_signals: [signal(symbol)] });
/** Put on file by a person: one still held, one filed under another heading, and one switched off since. */
const ADDED = [
  { symbol: 'ZIP.AX', company_name: 'Zip Private Pick', category: 'user_logged', is_active: true, scan_enabled: false, scan_timeframe: '1h', stock_signals: [] },
  { symbol: 'QOR.AX', company_name: 'Qoria Private Pick', category: 'software', is_active: true, scan_enabled: false, scan_timeframe: '1h', stock_signals: [] },
  { symbol: 'OLD.AX', company_name: 'Old Private Pick', category: 'user_logged', is_active: false, scan_enabled: false, scan_timeframe: '1h', stock_signals: [] },
];
let onFile: Array<ReturnType<typeof listed> | (typeof ADDED)[number]>;
const OWNED: Record<string, unknown[]> = {
  portfolio_positions: [{ id: 'lot-1', user_id: 'reader-ana', symbol: 'ZIP.AX', quantity: 4321, average_buy_price: 2.17, brokerage_fee: 0, purchase_date: '2026-03-02', notes: 'for the house deposit', is_active: true }],
  watchlist_items: [{ id: 'watch-1', user_id: 'reader-ana', symbol: 'QOR.AX', target_price: 3.33, target_signal_score: null, notes: 'ask Dad', is_active: true }],
};
const answer = (signedIn: boolean) => (call: Call) => {
  if (call.table === 'stock_tickers') {
    const only = call.filters.find(([kind, column]) => kind === 'in' && column === 'symbol')?.[2] as string[] | undefined;
    return { data: only ? onFile.filter((row) => only.includes(row.symbol)) : onFile };
  }
  if (call.table === 'stock_scanner_runs') return { data: [{ job_name: 'hourly_stock_scanner', status: 'success', started_at: new Date(START).toISOString(), finished_at: new Date(START).toISOString(), tickers_scanned: 2 }] };
  // Row-level security: a client with no sign-in is given nobody's rows.
  if (call.table in OWNED) return { data: signedIn && reader.id ? OWNED[call.table]!.filter((row) => (row as { user_id: string }).user_id === reader.id) : [] };
  return { data: [] };
};
let own: ReturnType<typeof fakeSupabase>;
let open: ReturnType<typeof fakeSupabase>;

/** A page of its own: React shares one read inside a request, and nothing here is one. */
const visit = async (id: string | null) => {
  reader.id = id;
  const { getDashboardData } = await import('@/lib/data');
  return getDashboardData();
};
const everythingKept = () => [...host.copies].map(([name, copy]) => name + copy.body).join('\n');

beforeEach(() => {
  host.copies.clear();
  host.behind.length = 0;
  prices.asked.length = 0;
  prices.failed.clear();
  prices.close = 100;
  onFile = [listed('MSFT'), listed('NVDA'), ...ADDED];
  own = fakeSupabase(answer(true));
  open = fakeSupabase(answer(false));
  db.own = own.client;
  db.open = open.client;
  vi.useFakeTimers({ toFake: ['Date'] });
  later(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('what is kept for everyone', () => {
  it('holds the scanned companies and nothing of the reader who happened to come first', async () => {
    const hers = await visit('reader-ana');
    expect(hers.mode).toBe('supabase');
    expect(hers.portfolio.map((row) => [row.symbol, row.quantity])).toEqual([['ZIP.AX', 4321]]);
    expect(hers.watchlist.map((row) => row.symbol)).toEqual(['QOR.AX']);

    const kept = everythingKept();
    expect(kept).toContain('NVDA');
    for (const hersAlone of ['ZIP.AX', 'QOR.AX', 'OLD.AX', 'Private Pick', 'reader-ana', 'lot-1', 'watch-1', '4321', '2.17', '3.33', 'house deposit', 'ask Dad']) expect(kept).not.toContain(hersAlone);
  });

  it('is read with no sign-in: the reader\'s own is asked only for the names that are theirs', async () => {
    await visit('reader-ana');
    const asked = own.calls.filter((call) => ['stock_tickers', 'stock_signals', 'stock_scanner_runs'].includes(call.table));
    expect(asked.map((call) => call.filters.find(([kind]) => kind === 'in')?.[2])).toEqual([['ZIP.AX', 'QOR.AX']]);
    expect(open.calls.map((call) => call.table)).not.toEqual(expect.arrayContaining(['portfolio_positions']));
  });

  it('gives each reader their own added companies, and nobody else\'s', async () => {
    const hers = await visit('reader-ana');
    expect(hers.tickers.map((row) => row.symbol)).toEqual(['MSFT', 'NVDA', 'QOR.AX', 'ZIP.AX']);
    for (const other of ['reader-ben', null]) {
      const page = await visit(other);
      expect(page.tickers.map((row) => row.symbol)).toEqual(['MSFT', 'NVDA']);
      expect(JSON.stringify(page)).not.toContain('Private Pick');
      expect(JSON.stringify(page)).not.toContain('OLD.AX');
      expect(page.portfolio).toEqual([]);
      expect(page.watchlist).toEqual([]);
    }
  });

  it('opens the next page on the prices already read, with the time they were read', async () => {
    const first = await visit(null);
    prices.close = 120;
    later(300);
    const second = await visit('reader-ben');
    expect(prices.asked).toEqual([['MSFT', 'NVDA']]);
    expect(second.signals.map((row) => [row.symbol, row.close, row.lastUpdated])).toEqual(first.signals.map((row) => [row.symbol, 100, new Date(START).toISOString()]));

    // Ten minutes on, the page still opens at once on that copy, and the next one has the new prices under their own time.
    later(660);
    expect((await visit(null)).signals.every((row) => row.close === 100 && row.lastUpdated === new Date(START).toISOString())).toBe(true);
    await Promise.all(host.behind.splice(0));
    expect((await visit(null)).signals.every((row) => row.close === 120 && row.lastUpdated === new Date(START + 660_000).toISOString())).toBe(true);
  });

  it('prices a company the scan took up since the copy was made, and drops one it no longer lists', async () => {
    await visit(null);
    onFile = [listed('AMD'), listed('NVDA')];
    later(61);
    await visit(null);
    await Promise.all(host.behind.splice(0));
    const page = await visit(null);
    expect(page.signals.map((row) => [row.symbol, row.close]).sort()).toEqual([['AMD', 100], ['NVDA', 100]]);
  });

  it('a price source that is down never replaces the last good prices', async () => {
    await visit(null);
    prices.failed = new Set(['MSFT', 'NVDA']);
    later(660);
    await visit(null);
    await Promise.all(host.behind.splice(0));
    const page = await visit(null);
    expect(page.signals.every((row) => row.close === 100 && row.lastUpdated === new Date(START).toISOString())).toBe(true);
  });

  it('a list that could not be read is said as that, and is not kept', async () => {
    db.open = fakeSupabase(() => ({ error: { message: 'down' } })).client;
    expect((await visit(null)).unavailable).toBe(true);
    expect(everythingKept()).not.toContain('NVDA');
    db.open = open.client;
    expect((await visit(null)).unavailable).toBeFalsy();
  });
});
