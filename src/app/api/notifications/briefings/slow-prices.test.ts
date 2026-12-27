/**
 * The morning read's prices for the last three setups, at their slowest: the market's closes, the check of whose
 * company a price is, then the shares' closes. All of it has to end inside the wait the read gives the section, or a
 * slow morning loses it. The route's own price read is driven here, with only the network stood in for.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lastThree, setupKey } from '@/lib/circle/last-three';
import type * as SendEdition from '@/lib/circle/send-edition';
import { EXTRAS_MS } from '@/lib/circle/send-edition';
// Loaded here because the company check loads it when first asked, which takes real time and not the test's clock.
import '@/lib/demo-data';
import { GET } from './route';

const { send, admin } = vi.hoisted(() => ({ send: vi.fn(), admin: vi.fn() }));
vi.mock('@/lib/circle/send-edition', async (original) => ({ ...(await original<typeof SendEdition>()), sendEdition: send }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: admin }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({}) }));
vi.mock('@/lib/notifications/scan-late', () => ({ checkScanIsCurrent: async () => undefined }));
vi.mock('@/lib/notifications/names-to-check', () => ({ checkNamesStillMatch: async () => undefined }));

const SECRET = 'x'.repeat(40);
// 8am in Sydney on Friday 18 December: the bell in New York on Thursday.
const NOW = Date.parse('2026-12-17T21:00:00Z');
const DAYS = ['2026-12-15', '2026-12-16', '2026-12-17'];
const limits = new WeakMap<AbortSignal, number>();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123456:test-token-never-real');
  // The same deadline on the test's clock, and how long it was.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const late = new AbortController();
    setTimeout(() => late.abort(new Error('too slow')), ms);
    limits.set(late.signal, ms);
    return late.signal;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('ends the slowest price read of the last three inside the time the read waits for it', async () => {
  send.mockResolvedValue('sent');
  await GET(new Request('https://example.test/api/notifications/briefings', { headers: { authorization: `Bearer ${SECRET}` } }));
  const { closes } = send.mock.calls[0]![0] as Parameters<typeof SendEdition.sendEdition>[0];

  // Every price arrives a moment before its own deadline, and the list of company names never does.
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) =>
    new Promise((resolve) => {
      const close = url.includes('GSPC') ? [6100, 6200, 6231] : [50, 100, 110];
      const timestamp = DAYS.map((day) => Date.parse(`${day}T14:30:00Z`) / 1000);
      const body = { chart: { result: [{ timestamp, meta: { longName: 'Example Orbital Co', exchangeTimezoneName: 'America/New_York' }, indicators: { quote: [{ close }] } }] } };
      setTimeout(() => resolve(Response.json(body)), limits.get(signal)! - 1);
    }),
  );
  const names = { select: () => names, limit: () => names, abortSignal: (signal: AbortSignal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) };
  admin.mockReturnValue({ from: () => names });

  const reads = [{ created_at: '2026-12-15T21:00:00Z', payload: { editionKeys: ['XORB', 'XIMG', 'XVOX'].map(setupKey) } }];
  let took: number | null = null;
  const read = lastThree(reads, NOW, closes!).then((found) => {
    took = Date.now() - NOW;
    return found;
  });
  // In small steps, so that each answer is taken up before the clock moves on.
  for (let step = 0; took === null && step < 300; step++) await vi.advanceTimersByTimeAsync(100);
  const found = await read;

  expect(found?.shares.map((share) => share.change?.toFixed(1))).toEqual(['10.0', '10.0', '10.0']);
  expect(admin).toHaveBeenCalledTimes(1);
  expect(took).toBeLessThan(EXTRAS_MS);
});
