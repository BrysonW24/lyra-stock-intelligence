/** A future's close that was rewritten: an earlier moment gives the first close, and the page today is read as before. Values are made up. */
import { beforeEach, expect, it, vi } from 'vitest';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { resetRecordedClosesForTests } from '@/lib/world/stored';

const URL_ = 'https://db.example.supabase.co';
const KEY = 'anon-key';
const FIRST = '2026-12-19T09:30:00.000Z';
const REWRITTEN = '2026-12-21T09:30:00.000Z';
const gold = (session_date: string, close: number, read_at: string) => ({ symbol: 'GC=F', session_date, close, read_at, timezone: 'America/New_York' });
const LAST = [gold('2026-12-17', 100, FIRST), gold('2026-12-18', 150, REWRITTEN)];
const VERSIONS = [gold('2026-12-17', 100, FIRST), gold('2026-12-18', 150, REWRITTEN), gold('2026-12-18', 125, FIRST)];

/** The two tables, answering as if the store ignored its filters. Without versions, the table is not there yet. */
const store = (versions?: unknown[]) => vi.fn(async (url: string | URL | Request) => {
  if (!String(url).includes('/world_session_versions?')) return Response.json(LAST);
  return versions ? Response.json(versions) : new Response('{}', { status: 404 });
});
async function goldAt(at: number | undefined, fetchImpl: ReturnType<typeof store>) {
  const read = await readCommodityPrices(at, fetchImpl, URL_, KEY);
  const lines = await readCommodityLines(at, fetchImpl, URL_, KEY);
  return [read.status === 'ok' ? read.prices.Gold?.price : read.status, lines.Gold?.closes];
}

beforeEach(() => resetRecordedClosesForTests());

it('gives the first close until the moment it was rewritten, then the second', async () => {
  const fetchImpl = store(VERSIONS);
  expect(await goldAt(Date.parse(FIRST) - 1, fetchImpl)).toEqual([undefined, undefined]);
  expect(await goldAt(Date.parse(FIRST), fetchImpl)).toEqual([125, [100, 125]]);
  expect(await goldAt(Date.parse(REWRITTEN) - 1, fetchImpl)).toEqual([125, [100, 125]]);
  expect(await goldAt(Date.parse(REWRITTEN), fetchImpl)).toEqual([150, [100, 150]]);
});

it('reads the last closes until the versions exist, and never gives the later close for the earlier one', async () => {
  const read = await readCommodityPrices(Date.parse(REWRITTEN) - 1, store(), URL_, KEY);
  // The rewritten session is left out, and one close alone is not a price.
  expect(read).toEqual({ status: 'ok', prices: {} });
});

it('asks only the last closes for the page today', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-22T00:00:00Z'));
  try {
    const fetchImpl = store(VERSIONS);
    expect(await goldAt(undefined, fetchImpl)).toEqual([150, [100, 150]]);
    for (const [url] of fetchImpl.mock.calls) expect(String(url)).toContain('/world_sessions?');
  } finally {
    clock.mockRestore();
  }
});

it('says the read failed when every page of versions is full, so an old close never passes for the last', async () => {
  const full = Array.from({ length: 1000 }, () => VERSIONS[0]);
  expect(await readCommodityPrices(Date.parse(REWRITTEN), store(full), URL_, KEY)).toEqual({ status: 'failed' });
});

/** A first page with no room left, and what the second page answers. */
const pages = (second: () => Response) => vi.fn(async (url: string | URL | Request) => {
  if (String(url).includes('&offset=1000')) return second();
  return Response.json(Array.from({ length: 1000 }, () => VERSIONS[0]));
});

it('reads on when one page of versions is full, and the last close comes from the second page', async () => {
  const fetchImpl = pages(() => Response.json(VERSIONS.slice(1)));
  const read = await readCommodityPrices(Date.parse(REWRITTEN), fetchImpl, URL_, KEY);
  expect(read.status === 'ok' ? read.prices.Gold?.price : read.status).toBe(150);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  // The same order on both pages, with nothing left to chance between two readings of one session.
  for (const [url] of fetchImpl.mock.calls) expect(String(url)).toContain('&order=symbol,session_date,read_at&');
});

it('says the read failed when a later page is not answered', async () => {
  const fetchImpl = pages(() => new Response('{}', { status: 500 }));
  expect(await readCommodityPrices(Date.parse(REWRITTEN), fetchImpl, URL_, KEY)).toEqual({ status: 'failed' });
});
