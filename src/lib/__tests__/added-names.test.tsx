// @vitest-environment jsdom
/**
 * The stock list holds the companies Lyra scans and the reader's own names, on the pages and in Settings. The ideas
 * and scores kept for everyone hold the companies Lyra scans. The companies and people are made up.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

type Row = Record<string, unknown>;
type ServerRead = 'works' | 'finds no key' | 'is refused' | 'breaks';
const { db } = vi.hoisted(() => ({
  db: { tables: {} as Record<string, Record<string, unknown>[]>, user: null as string | null, tour: false, some: false, server: 'works' as string, kept: [] as unknown[] },
}));

function client(server: boolean, refused = false) {
  return {
    auth: { getUser: async () => ({ data: { user: db.user ? { id: db.user } : null }, error: null }) },
    from(table: string) {
      let rows = [...(db.tables[table] ?? [])];
      if (!server && table === 'stock_tickers' && db.some) rows = rows.filter((row) => row.scan_enabled === true || (row.is_active === false && row.category !== null && row.category !== 'user_logged'));
      if (!server && rows.some((row) => 'user_id' in row)) rows = rows.filter((row) => row.user_id === db.user);
      const chain: Record<string, unknown> = {
        eq: (column: string, value: unknown) => { if (!column.includes('.')) rows = rows.filter((row) => row[column] === value); return chain; },
        in: (column: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[column])); return chain; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        upsert: async (row: Row, { ignoreDuplicates = false }: { ignoreDuplicates?: boolean } = {}) => {
          const stored = (db.tables[table] ??= []);
          const at = stored.findIndex(({ symbol }) => symbol === row.symbol);
          if (at < 0) stored.push({ sector: null, industry: null, scan_timeframe: null, stock_signals: [], ...row });
          else if (!ignoreDuplicates) stored[at] = { ...stored[at], ...row };
          return { error: null };
        },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(refused ? { data: null, error: { message: 'refused' } } : { data: rows, error: null }).then(resolve),
      };
      for (const method of ['select', 'order', 'limit', 'range', 'gte', 'gt', 'lt', 'lte', 'or', 'not', 'is', 'neq', 'abortSignal']) chain[method] = () => chain;
      return chain;
    },
  };
}
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => (db.tour && name === 'lyra_demo' ? { value: '1' } : undefined), getAll: () => [] }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/settings' }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => client(false),
  createSupabaseServiceClient: () => client(true),
  getSessionUser: async () => (db.user ? { id: db.user } : null),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    if (db.server === 'breaks') throw new Error('no connection');
    return db.server === 'finds no key' ? null : client(true, db.server === 'is refused');
  },
}));
vi.mock('@/lib/cache', async (original) => {
  const real = await original<typeof import('@/lib/cache')>();
  return { ...real, cacheSet: async (key: string, value: unknown, seconds: number) => { db.kept.push([key, value]); return real.cacheSet(key, value, seconds); } };
});
vi.mock('@/lib/live-signals', () => ({ applyLiveSignals: async (signals: unknown) => signals }));
vi.mock('@/lib/market/corporate-actions', () => ({ readHoldingActions: async () => ({}), readActions: async () => ({ splits: [] }) }));
const quoted = vi.fn(async (_symbol: string): Promise<Row> => ({ valid: false, price: null, currency: null }));
vi.mock('@/lib/market/quote', () => ({ lookupMarketQuote: (symbol: string) => quoted(symbol) }));
// The frame's own drawing is not what is tested here.
vi.mock('@/components/AppShellClient', () => ({ AppShellClient: () => null }));

import { GET as namesScored } from '@/app/api/names-scored/route';
import { AppShell } from '@/components/AppShell';
import { ScanSettings } from '@/components/settings/ScanSettings';
import { resetCacheForTests } from '@/lib/cache';
import { readMadeChanges } from '@/lib/changes/server';
import { getDashboardData } from '@/lib/data';
import { readIdeas } from '@/lib/loop/read-idea';
import { ensureTickerExists } from '@/lib/supabase/ticker';

// Thursday 24 December 2026, 1pm in Sydney, after Wednesday's last bar in New York.
const THURSDAY = Date.parse('2026-12-24T02:00:00Z');
const LAST = '2026-12-23T20:30:00+00:00';
const score = (symbol: string): Row => ({ symbol, timeframe: '1h', candle_time: LAST, signal_score: 70, signal_type: 'momentum_recovery_v1', signal_status: 'watchlist_setup', raw_payload: { close: 10 } });
const stock = (symbol: string, company_name: string, more: Row = {}): Row => ({ symbol, company_name, sector: null, industry: 'Software', category: 'software', exchange: 'NASDAQ', is_active: true, scan_enabled: true, scan_timeframe: '1h', stock_signals: [], ...more });
const added = (symbol: string, company_name: string, more: Row = {}) => stock(symbol, company_name, { category: 'user_logged', industry: null, scan_enabled: false, ...more });
const holding = (user_id: string, symbol: string): Row => ({ id: `${user_id}-${symbol}`, user_id, symbol, quantity: 1, average_buy_price: 10, brokerage_fee: 0, purchase_date: null, notes: null, is_active: true });
const watched = (user_id: string, symbol: string): Row => ({ id: `${user_id}-${symbol}`, user_id, symbol, target_price: null, target_signal_score: null, notes: null, is_active: true });

const ANYONES = /ANNX|Ann Added|GONX|Ann Gone|BOBX|Bob Added|CATX|Cat Watches/;
/** Each reader's own. */
const OWN: Record<string, RegExp> = { ann: /ANNX|Ann Added|GONX|Ann Gone/, bob: /BOBX|Bob Added/, cat: /CATX|Cat Watches/ };

beforeEach(() => {
  quoted.mockClear();
  resetCacheForTests();
  installMemoryStorage();
  Object.assign(db, {
    user: null, tour: false, some: false, server: 'works', kept: [],
    tables: {
      stock_tickers: [
        stock('AAAX', 'Alder Works', { stock_signals: [score('AAAX')] }),
        stock('OFFX', 'Switched Off', { is_active: false, scan_enabled: false }),
        added('ANNX', 'Ann Added'),
        // Scanned once, so an old score of it is still on file.
        added('BOBX', 'Bob Added', { stock_signals: [score('BOBX')] }),
        added('CATX', 'Cat Watches'),
        added('GONX', 'Ann Gone', { is_active: false }),
        added('NOWX', 'Now Scanned', { scan_enabled: true }),
        // Neither is known to be Lyra's own, so neither is listed.
        stock('EMPX', 'Empty Switch', { scan_enabled: null }),
        stock('NOCX', 'No Category', { category: null, is_active: false, scan_enabled: false }),
      ],
      stock_signals: [score('AAAX')],
      signal_outcomes: [{ symbol: 'AAAX', signal_status: 'watchlist_setup', signal_candle_time: '2026-12-21T20:30:00Z', return_20d: null, scan_return_20d: null, index_return_20d: null, created_at: '2026-12-23T22:00:00Z' }],
      portfolio_positions: [holding('ann', 'ANNX'), holding('ann', 'GONX'), holding('bob', 'BOBX')],
      watchlist_items: [watched('cat', 'CATX')],
    },
  });
});
afterEach(cleanup);

const settings = async () => {
  const data = await getDashboardData();
  await act(async () => { render(<ScanSettings data={data} readAt="2026-12-24T02:00:00Z" />); });
};
const search = (value: string) => fireEvent.change(screen.getByLabelText('Find a name'), { target: { value } });
const counted = () => screen.getByRole('region', { name: 'Scan list' }).textContent;

describe.each([['all', false], ['some', true]])('the stock list, from %s rows', (_name, some) => {
  beforeEach(() => { db.some = some; });

  it.each([
    ['signed out', null, false, ['AAAX', 'NOWX'], []],
    ['on Look around', null, true, ['AAAX', 'NOWX'], []],
    ['ann, who holds one', 'ann', false, ['AAAX', 'NOWX', 'ANNX'], ['GONX']],
    ['bob, who holds one', 'bob', false, ['AAAX', 'NOWX', 'BOBX'], []],
    ['cat, who watches one', 'cat', false, ['AAAX', 'NOWX', 'CATX'], []],
  ])('someone %s gets the companies Lyra scans and their own', async (_who, user, tour, names, ownRetired) => {
    Object.assign(db, { user, tour });
    const data = await getDashboardData();
    expect(data.unavailable).toBeUndefined();
    expect(Boolean(data.lookAround)).toBe(tour);
    expect(data.tickers.map(({ symbol }) => symbol)).toEqual(names);
    expect(data.signals.map(({ symbol }) => symbol)).toEqual(['AAAX']);
    expect(data.retiredSymbols).toEqual(['OFFX', ...ownRetired]);
    const source = JSON.stringify(await AppShell({ data, children: null, publicPage: true }));
    expect(source).toContain('Alder Works');
    expect(source).not.toMatch(/EMPX|Empty Switch|NOCX|No Category/);
    for (const [owner, words] of Object.entries(OWN)) if (owner !== user) expect(source).not.toMatch(words);
  });

  it('a company they added has its name beside it, and one switched off is never priced', async () => {
    db.user = 'ann';
    const { portfolio } = await getDashboardData();
    expect(portfolio.find(({ symbol }) => symbol === 'GONX')).toMatchObject({ retired: true });
    expect(quoted.mock.calls.map(([symbol]) => symbol)).toEqual(['ANNX']);
  });

  it('their list of changes names a company they added', async () => {
    db.user = 'ann';
    db.tables.user_trade_logs = [{ id: 't1', user_id: 'ann', symbol: 'ANNX', quantity_delta: 1, fill_price: 10, currency: 'USD', status: 'applied', source: 'chat', created_at: '2026-12-20T00:00:00Z' }];
    const { changes } = await readMadeChanges(client(false) as never, 'ann');
    expect(changes.map(({ symbol, company }) => [symbol, company])).toEqual([['ANNX', 'Ann Added']]);
  });

  it('one just added is on the next page at once: in Portfolio, in Watchlist and in the search of names', async () => {
    db.user = 'ann';
    quoted.mockResolvedValueOnce({ valid: true, symbol: 'ZEDX', name: 'Zed New', exchange: 'NASDAQ', price: 5, currency: 'USD' });
    expect(await ensureTickerExists('ZEDX')).toEqual({ ok: true, symbol: 'ZEDX' });
    db.tables.portfolio_positions!.push(holding('ann', 'ZEDX'));
    db.tables.watchlist_items!.push(watched('ann', 'ZEDX'));
    const data = await getDashboardData();
    expect(data.portfolio.map(({ symbol }) => symbol)).toContain('ZEDX');
    expect(data.watchlist.map(({ symbol, companyName }) => [symbol, companyName])).toEqual([['ZEDX', 'Zed New']]);
    await settings();
    search('zed');
    expect(screen.getByRole('status').textContent).toBe('1 of 4 names');
    cleanup();
    db.user = 'bob';
    expect(JSON.stringify(await getDashboardData())).not.toMatch(/ZEDX|Zed New/);
  });

  it('Settings lists, counts and finds the same companies as the rest of the app', async () => {
    await settings();
    expect(counted()).toContain('Lyra scans2names');
    expect(counted()).not.toContain('not scanned');
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
    search('added');
    expect(screen.getByRole('status').textContent).toBe('0 of 2 names');
    cleanup();

    db.user = 'ann';
    await settings();
    expect(counted()).toContain('Lyra scans2names');
    expect(counted()).toContain('1 on file, not scanned');
    search('added');
    expect(screen.getByRole('status').textContent).toBe('1 of 3 names');
    search('');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 3' }));
    expect(screen.getByRole('region', { name: 'Names' }).textContent).toContain('Ann Added');
    expect(document.body.textContent).not.toMatch(OWN.bob!);
  });

  it('the ideas and the scores kept for everyone hold the companies Lyra scans', async () => {
    for (const user of ['ann', 'bob', null]) {
      db.user = user;
      await getDashboardData();
      await namesScored(new Request('http://lyra.test/api/names-scored'));
      if (user) await readMadeChanges(client(false) as never, user);
      if (user) expect((await readIdeas(client(false) as never, user, THURSDAY)).state).toBe('ready');
    }
    const kept = JSON.stringify(db.kept);
    expect(kept).toContain('loop:ideas');
    expect(kept).toContain('names-scored');
    expect(kept).toContain('AAAX');
    expect(kept).not.toMatch(ANYONES);
  });
});

it.each<ServerRead>(['finds no key', 'is refused', 'breaks'])('when the server\'s own read %s, every added company is left out and the page still loads', async (server) => {
  Object.assign(db, { user: 'ann', server });
  const data = await getDashboardData();
  expect(data.unavailable).toBeUndefined();
  expect(data.tickers.map(({ symbol }) => symbol)).toEqual(['AAAX', 'NOWX']);
  // Their own holding stays, by its ticker.
  expect(data.portfolio.map(({ symbol }) => symbol)).toContain('ANNX');
  expect(JSON.stringify(data)).not.toMatch(/Ann Added|Bob Added|BOBX/);
});

it('a company put on file while its name was being looked up is left as it is', async () => {
  const onFile = stock('ZEDX', 'Zed Works');
  quoted.mockImplementationOnce(async () => {
    db.tables.stock_tickers!.push(onFile);
    return { valid: true, symbol: 'ZEDX', name: 'Zed New', exchange: 'NASDAQ', price: 5, currency: 'USD' };
  });
  expect(await ensureTickerExists('ZEDX')).toEqual({ ok: true, symbol: 'ZEDX' });
  expect(db.tables.stock_tickers!.filter(({ symbol }) => symbol === 'ZEDX')).toEqual([onFile]);
});
