/** The monthly forward test's door: only the job with the shared secret opens it, and a failed reading is red. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const run = vi.fn();
vi.mock('@/lib/research/forward-test-run', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/research/forward-test-run')>()),
  runForwardTest: (deps: unknown) => run(deps),
}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => null }));

import { POST } from '../route';

const call = (secret?: string) => POST(new Request('https://lyra.test/api/ingestion/forward-test', { method: 'POST', headers: secret ? { 'x-notification-secret': secret } : {} }));
const read = (...verdicts: string[]) => ({ status: 'read', rules: 'r', readTo: '2027-12-01', readings: verdicts.map((verdict) => ({ verdict })) });

beforeEach(() => {
  run.mockReset().mockResolvedValue({ status: 'none-saved' });
  vi.stubEnv('NOTIFICATION_DISPATCH_SECRET', 'made-up-secret');
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/ingestion/forward-test', () => {
  it('does nothing without the secret, with a wrong one, or when none is set', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('made-up-secreT')).status).toBe(401);
    vi.stubEnv('NOTIFICATION_DISPATCH_SECRET', '');
    expect((await call('')).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it('is green while off, with nothing saved, and on a reading that is not behind', async () => {
    for (const answer of [{ status: 'off' }, { status: 'none-saved' }, read('too early', 'ahead, could be luck', 'ahead')]) {
      run.mockResolvedValue(answer);
      const response = await call('made-up-secret');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, ...answer });
    }
  });

  it('is red when it could not be run, or when one horizon is behind', async () => {
    for (const answer of [{ status: 'no-database' }, { status: 'not-read', detail: 'closes' }, { status: 'no-prices', detail: 'ASX' }, read('too early', 'behind', 'too early')]) {
      run.mockResolvedValue(answer);
      const response = await call('made-up-secret');
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ ok: false, ...answer });
    }
  });
});
