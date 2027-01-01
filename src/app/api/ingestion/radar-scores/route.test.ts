import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';
import { saveRadarScoreDay } from '@/lib/market/radar-score-days';

vi.mock('@/lib/market/radar-score-days', () => ({ saveRadarScoreDay: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({}) }));

const secret = 'x'.repeat(40);
const ask = (token: string) => GET(new Request('https://example.test/api/ingestion/radar-scores', { headers: { authorization: `Bearer ${token}` } }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('the nightly Radar scores timer', () => {
  it('does nothing without the timer key, or off the live site', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await ask(secret)).status).toBe(401);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await ask('y'.repeat(40))).status).toBe(401);
    expect((await ask('')).status).toBe(401);
    expect(saveRadarScoreDay).not.toHaveBeenCalled();
  });

  it('answers 503 when a save fails, and 200 while the table does not exist yet', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.mocked(saveRadarScoreDay).mockResolvedValueOnce({ status: 'failed', reason: 'no-prices' });
    expect((await ask(secret)).status).toBe(503);
    vi.mocked(saveRadarScoreDay).mockRejectedValueOnce(new Error('down'));
    expect((await ask(secret)).status).toBe(503);
    vi.mocked(saveRadarScoreDay).mockResolvedValueOnce({ status: 'not-applied' });
    const early = await ask(secret);
    expect([early.status, await early.json()]).toEqual([200, { status: 'not-applied' }]);
  });
});
