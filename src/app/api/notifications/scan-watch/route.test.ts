import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import config from '../../../../../vercel.json';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({ from }) }));
import { GET } from './route';

const secret = 'x'.repeat(40);
const start = (key = secret) => GET(new Request('https://example.test/api/notifications/scan-watch', { headers: { authorization: `Bearer ${key}` } }));
const logged = vi.spyOn(console, 'info').mockImplementation(() => {});
const lines = () => logged.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown);
const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 200 }));

function newestScan(finished_at: string) {
  const runs: Record<string, () => unknown> = { select: () => runs, eq: () => runs, not: () => runs, order: () => runs, limit: async () => ({ data: [{ finished_at }], error: null }) };
  const claims = { select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }), insert: async () => ({ error: null }), upsert: async () => ({ error: null }) };
  from.mockImplementation((table: string) => (table === 'stock_scanner_runs' ? runs : claims));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T17:25:00Z') });
  vi.stubEnv('CRON_SECRET', secret);
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('OPS_TELEGRAM_BOT_TOKEN', 'ops-token');
  vi.stubEnv('OPS_TELEGRAM_CHAT_ID', '1');
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('tells the owner, without a sound, that scans stopped while the US market is open', async () => {
  newestScan('2026-12-22T14:00:00Z');
  const res = await start();
  expect([res.status, await res.json()]).toEqual([200, { result: 'checked' }]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0]?.[1].body))).toMatchObject({ chat_id: '1', disable_notification: true });
  // 11:30am in New York closed a bar at 16:30 UTC, and no scan has finished since 14:00.
  expect(lines()).toEqual([{ at: 'scan.watch', found: 'told_late', finished: '2026-12-22T14:00:00.000Z', barClosed: '2026-12-22T16:30:00.000Z' }]);
});

it('says nothing while scans are finishing', async () => {
  newestScan('2026-12-22T17:00:00Z');
  expect((await start()).status).toBe(200);
  expect(send).not.toHaveBeenCalled();
  expect(lines()).toEqual([{ at: 'scan.watch', found: 'current', finished: '2026-12-22T17:00:00.000Z', barClosed: '2026-12-22T16:30:00.000Z' }]);
});

it('logs that it looked at nothing while no ops chat is set', async () => {
  vi.stubEnv('OPS_TELEGRAM_CHAT_ID', '');
  expect((await start()).status).toBe(200);
  expect(from).not.toHaveBeenCalled();
  expect(lines()).toEqual([{ at: 'scan.watch', found: 'off', seen: false }]);
});

it('reads nothing for a caller without the secret, or outside Production', async () => {
  expect((await start('y'.repeat(40))).status).toBe(401);
  vi.stubEnv('VERCEL_ENV', 'preview');
  expect((await start()).status).toBe(401);
  expect(from).not.toHaveBeenCalled();
  expect(logged).not.toHaveBeenCalled();
});

it('is asked twice an hour through the whole US session, in summer and in winter', () => {
  const cron = config.crons.find((c) => c.path === '/api/notifications/scan-watch');
  const [minutes, hours, , , days] = (cron?.schedule ?? '').split(' ');
  expect(minutes.split(',')).toHaveLength(2);
  const [first, last] = hours.split('-').map(Number);
  expect(first).toBeLessThanOrEqual(13); // 9:30am in New York in summer
  expect(last).toBeGreaterThanOrEqual(21); // 4pm in New York in winter
  expect(days).toBe('1-5');
});
