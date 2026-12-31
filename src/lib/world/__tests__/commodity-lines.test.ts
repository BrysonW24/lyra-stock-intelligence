/**
 * The lines Commodities draws come from the closes the world board already records. Nothing recorded is no line,
 * and a read that did not answer is no line either: the page keeps its prices and draws nothing it does not hold.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LINE_WINDOW_DAYS, readCommodityLines } from '@/lib/world/commodity-lines';
import { recordedCommodityFutures } from '@/lib/world/commodity-prices';
import { resetRecordedClosesForTests } from '@/lib/world/stored';

const URL_ = 'https://db.example.supabase.co';
const KEY = 'anon-key';
const NOW = Date.parse('2026-12-24T03:00:00Z'); // 2:00 pm Sydney, 24 Dec

/** world_sessions rows as PostgREST returns them: a numeric column can arrive as text. */
const rows = (symbol: string, closes: [string, number | string][]) => closes.map(([session_date, close]) => ({
  symbol, session_date, close, timezone: 'Etc/UTC', read_at: new Date(Date.parse(session_date) + 86_400_000).toISOString(),
}));
const answering = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));

beforeEach(() => resetRecordedClosesForTests());

describe('readCommodityLines', () => {
  it('gives each recorded future its days and closes, oldest first, under the name of its material', async () => {
    const fetchImpl = answering([
      ...rows('GC=F', [['2026-12-21', 4400], ['2026-12-22', '4500.0'], ['2026-12-23', '4545.0']]),
      ...rows('CL=F', [['2026-12-22', 60], ['2026-12-23', 58.5]]),
    ]);
    const lines = await readCommodityLines(NOW, fetchImpl, URL_, KEY);
    expect(lines.Gold).toEqual({ days: ['2026-12-21', '2026-12-22', '2026-12-23'], closes: [4400, 4500, 4545] });
    expect(lines['Crude oil']).toEqual({ days: ['2026-12-22', '2026-12-23'], closes: [60, 58.5] });
    expect(Object.keys(lines).sort()).toEqual(['Crude oil', 'Gold']);
  });

  it('asks once, for the recorded futures only, six months back, and never writes', async () => {
    const fetchImpl = answering([]);
    await readCommodityLines(NOW, fetchImpl, URL_, KEY);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const asked = decodeURIComponent(url);
    for (const future of recordedCommodityFutures()) expect(asked).toContain(`"${future.symbol}"`);
    const since = new Date(NOW - LINE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
    expect(asked).toContain(`session_date=gte.${since}`);
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it('draws no line from one close, and leaves out a close that is not a price', async () => {
    const lines = await readCommodityLines(NOW, answering([
      ...rows('GC=F', [['2026-12-23', 4545]]),
      ...rows('CL=F', [['2026-12-21', 61], ['2026-12-22', 0], ['2026-12-23', 58.5]]),
    ]), URL_, KEY);
    expect(lines.Gold).toBeUndefined();
    expect(lines['Crude oil']).toEqual({ days: ['2026-12-21', '2026-12-23'], closes: [61, 58.5] });
  });

  it('gives no lines when the read is refused, and none without a database, where it asks nothing', async () => {
    const refused = vi.fn().mockResolvedValue(new Response('no', { status: 500 }));
    expect(await readCommodityLines(NOW, refused, URL_, KEY)).toEqual({});
    const fetchImpl = vi.fn();
    expect(await readCommodityLines(NOW, fetchImpl, '', '')).toEqual({});
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
