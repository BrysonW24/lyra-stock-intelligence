/** Home counts these awards. A read nobody answered must reach it as a failure, not as a list of none. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ db: null as unknown, contracts: vi.fn(async (_companies: { symbol: string }[]) => ({ ok: true, contracts: [] })), read: vi.fn(), store: vi.fn(async (..._args: unknown[]) => 1), later: [] as (() => unknown)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (work: () => unknown) => { mocks.later.push(work); } }));
vi.mock('@/lib/ingestion/usaspending', () => ({ resolveGovAwards: mocks.read }));
vi.mock('@/lib/ingestion/store-awards', async (original) => ({ ...(await original<typeof import('@/lib/ingestion/store-awards')>()), storeLiveAwards: mocks.store }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => mocks.db }));
vi.mock('@/lib/ingestion/new-contracts', () => ({ fetchNewContracts: mocks.contracts, storeNewContracts: async () => 0 }));

import { GET } from './route';

const answer = (over: object) => ({
  awards: [], source: 'none', fetchedAt: '2026-12-24T00:00:00Z', lastReadAt: '', liveAwardCount: 0,
  recipientsQueried: 30, recipientsSucceeded: 0, recipientsWithAwards: 0, readStatus: 'failed', ...over,
});

beforeEach(() => { mocks.later.length = 0; mocks.store.mockClear(); });

it('says a silent source failed, and lets nobody hold on to that', async () => {
  mocks.read.mockResolvedValue(answer({}));
  const response = await GET();
  expect((await response.json()).ok).toBe(false);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(mocks.store).not.toHaveBeenCalled();
});

it('answers with what is held, then stores what was read after the reply', async () => {
  const rest = answer({ readStatus: 'complete', recipientsSucceeded: 30, source: 'live', lastReadAt: '2026-12-24T07:00:30Z' });
  mocks.read.mockResolvedValue(answer({ readStatus: 'partial', recipientsSucceeded: 4, source: 'live', lastReadAt: '2026-12-24T07:00:08Z', rest: Promise.resolve(rest) }));
  const response = await GET();
  const body = await response.json();
  expect(body).toMatchObject({ ok: true, source: 'live', readStatus: 'partial' });
  // Nobody may be handed this part after the rest has been read.
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(body.rest).toBeUndefined();
  expect(mocks.store).toHaveBeenCalledTimes(1);
  await Promise.all(mocks.later.map((work) => work()));
  expect(mocks.store).toHaveBeenCalledTimes(2);
  expect(mocks.store.mock.calls[1]![1]).toBe(rest.awards);
});

it('reports a clipped company even when all companies answered, without caching the partial reply', async () => {
  mocks.read.mockResolvedValue(answer({ readStatus: 'partial', recipientsSucceeded: 30, truncatedRecipients: ['AMSC'] }));
  const response = await GET();
  expect(await response.json()).toMatchObject({ readStatus: 'partial', truncatedRecipients: ['AMSC'] });
  expect(response.headers.get('cache-control')).toBe('no-store');
});

it('says how many a finished search found where only the largest are sent', async () => {
  mocks.read.mockResolvedValue(answer({ readStatus: 'complete', recipientsSucceeded: 30, foundCounts: { AMSC: 48 } }));
  expect(await (await GET()).json()).toMatchObject({ readStatus: 'complete', foundCounts: { AMSC: 48 } });
});

it('lets a whole answer be held, and answers inside the eight seconds Home gives it', async () => {
  mocks.read.mockResolvedValue(answer({ readStatus: 'complete', recipientsSucceeded: 30 }));
  const response = await GET();
  expect(response.headers.get('cache-control')).toContain('s-maxage=1800');
  expect(mocks.read.mock.calls.at(-1)![0].waitMs).toBeLessThan(8_000);
});

it('looks for contracts of the companies Lyra scans and the theme companies, and of no other', async () => {
  const listed = [['AAAX', true, true], ['ADDX', true, false], ['OFFX', false, false]].map(([symbol, is_active, scan_enabled]) => ({ symbol, company_name: `${symbol} Works`, is_active, scan_enabled }));
  mocks.db = {
    from: () => {
      let rows: Record<string, unknown>[] = listed;
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === value); return query; },
        limit: async () => ({ data: rows, error: null }),
      };
      return query;
    },
  };
  mocks.read.mockResolvedValue(answer({ readStatus: 'complete', recipientsSucceeded: 30 }));
  await GET();
  await Promise.all(mocks.later.map((work) => work()));
  mocks.db = null;
  const asked = mocks.contracts.mock.calls[0]![0].map(({ symbol }) => symbol);
  expect(asked).toContain('AAAX');
  expect(asked.length).toBeGreaterThan(1);
  expect(asked).not.toEqual(expect.arrayContaining(['ADDX']));
  expect(asked).not.toEqual(expect.arrayContaining(['OFFX']));
});

it('clears only older searched copies of a fully reversed award without adding a winner', async () => {
  const url = 'https://www.usaspending.gov/award/CONT_AWD_FA910126PB065_9700_-NONE-_-NONE-';
  const readAt = '2027-01-01T06:42:00Z';
  const prior = '2026-12-27T01:00:00Z';
  const data = [{ id: 'usa-umac-test', source_url: url, tickers: ['UMAC'], read_at: prior, amount_usd: 5780.02 }];
  const match = vi.fn(async () => ({ data, error: null }));
  const eq = vi.fn().mockReturnThis();
  const update = vi.fn(() => ({ eq, error: null }));
  mocks.db = { from: () => ({ update, select: () => ({ eq: () => ({ in: match }) }) }) };
  const balanceUpdates = [{ url, readAt, symbol: 'UMAC', usd: 0, text: '$0' }];
  mocks.read.mockResolvedValue(answer({ readStatus: 'complete', lastReadAt: readAt, balanceUpdates }));
  try {
    const body = await (await GET()).json();
    expect(body.awards).toEqual([]);
    expect(body.balanceUpdates).toBeUndefined();
    expect(update).not.toHaveBeenCalled();
    await mocks.later[0]!();
    expect(update).toHaveBeenCalledWith({ amount_usd: 0, amount_text: '$0', read_at: readAt });
    expect(eq).toHaveBeenCalledWith('kind', 'contract');
    expect(match).toHaveBeenCalledWith('source_url', [url]);
    expect(eq).toHaveBeenCalledWith('read_at', prior);
    expect(eq).toHaveBeenCalledWith('source_url', url);
    expect(eq).toHaveBeenCalledWith('id', data[0]!.id);
  } finally {
    mocks.db = null;
  }
});

it('retries a failed top-three save before allowing displaced records to advance the read time', async () => {
  const lastReadAt = '2027-01-01T06:43:00Z';
  mocks.read.mockResolvedValue(answer({ readStatus: 'complete', lastReadAt, awards: [{ id: 'usa-top' }], balanceUpdates: [{ usd: 500 }] }));
  mocks.db = {};
  mocks.store.mockResolvedValueOnce(0);
  try {
    expect((await (await GET()).json()).counts.stored).toBe(0);
    expect(mocks.later).toHaveLength(1); // Only the independent weekly read.
    expect((await (await GET()).json()).counts.stored).toBe(1);
    expect(mocks.store).toHaveBeenCalledTimes(2);
  } finally {
    mocks.db = null;
  }
});

it('does not let a complete but superseded answer outlive the refresh', async () => {
  const updated = answer({ readStatus: 'complete', recipientsSucceeded: 30 });
  for (const state of [{ rest: Promise.resolve(updated) }, { sourceSilent: true }]) {
    mocks.read.mockResolvedValue({ ...updated, ...state });
    expect((await GET()).headers.get('cache-control')).toBe('no-store');
  }
});
