/** The daily save's door: only the job with the shared secret opens it, it says counts and labels only, and a day that was not saved is red. */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const job = vi.fn();
vi.mock('@/lib/research/factor-day', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/research/factor-day')>()),
  saveFactorDay: (deps: unknown) => job(deps),
}));
vi.mock('@/app/api/health/scanner', () => ({ readScannerHealth: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => null }));

import { POST } from '../route';

const call = (secret?: string, query = '') => POST(new Request(`https://lyra.test/api/ingestion/factor-days${query}`, { method: 'POST', headers: secret ? { 'x-notification-secret': secret } : {} }));
const saved = { status: 'saved', day: '2026-12-30', companies: 6, added: 6, already: 0, ranked: { recovery: 6, 'six-month': 6, 'three-year': 6 }, measured: { technical: 6 }, unread: [] };

beforeEach(() => {
  job.mockReset().mockResolvedValue(saved);
  vi.stubEnv('NOTIFICATION_DISPATCH_SECRET', 'made-up-secret');
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/ingestion/factor-days', () => {
  it('does nothing without the secret, with a wrong one, or when none is set', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('made-up-secreT')).status).toBe(401);
    vi.stubEnv('NOTIFICATION_DISPATCH_SECRET', '');
    expect((await call('')).status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  it('answers a saved day with its counts', async () => {
    const response = await call('made-up-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ...saved });
    expect(job).toHaveBeenCalledTimes(1);
    expect(job.mock.calls[0]![0]).toMatchObject({ now: expect.any(Date), db: null, scan: expect.any(Function), lastTry: false });
  });

  it('tells the job when it is the last try of the day', async () => {
    await call('made-up-secret', '?last=1');
    await call('made-up-secret', '?last=0');
    expect(job.mock.calls.map(([deps]) => deps.lastTry)).toEqual([true, false]);
  });

  it('is green while switched off and on a day the market is shut', async () => {
    job.mockResolvedValue({ status: 'off' });
    const off = await call('made-up-secret');
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ ok: true, status: 'off' });
    job.mockResolvedValue({ status: 'not-saved', day: '2026-12-25', reason: 'not-a-trading-day' });
    expect((await call('made-up-secret')).status).toBe(200);
    job.mockResolvedValue({ status: 'held', day: '2026-12-30', companies: 6, reason: 'scan-not-complete', detail: 'failed' });
    expect((await call('made-up-secret')).status).toBe(200);
  });

  it('is red, with the reason, when a day that should have been saved was not', async () => {
    const partial = { status: 'not-saved', day: '2026-12-30', reason: 'scan-not-complete', detail: 'partial' };
    job.mockResolvedValue(partial);
    const response = await call('made-up-secret');
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, ...partial });
    for (const reason of ['partial-read', 'evening-not-in', 'not-read', 'not-applied', 'save-failed', 'before-the-close']) {
      job.mockResolvedValue({ status: 'not-saved', day: '2026-12-30', reason });
      expect((await call('made-up-secret')).status).toBe(503);
    }
  });
});
