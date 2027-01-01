import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';
import { saveThemeDay } from '@/lib/news/theme-days';

vi.mock('@/lib/news/theme-days', () => ({ saveThemeDay: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({}) }));

const secret = 'x'.repeat(40);
const ask = (token: string) => GET(new Request('https://example.test/api/ingestion/news-theme-days', { headers: { authorization: `Bearer ${token}` } }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('the daily news themes timer', () => {
  it('does nothing without the timer key, or off the live site', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await ask(secret)).status).toBe(401);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await ask('y'.repeat(40))).status).toBe(401);
    expect((await ask('')).status).toBe(401);
    expect(saveThemeDay).not.toHaveBeenCalled();
  });

  it('answers 503 when a save fails, and 200 while the table does not exist yet', async () => {
    vi.stubEnv('CRON_SECRET', secret);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.mocked(saveThemeDay).mockResolvedValueOnce({ status: 'failed', reason: 'no-news-read' });
    expect((await ask(secret)).status).toBe(503);
    vi.mocked(saveThemeDay).mockRejectedValueOnce(new Error('down'));
    expect((await ask(secret)).status).toBe(503);
    vi.mocked(saveThemeDay).mockResolvedValueOnce({ status: 'not-applied' });
    const early = await ask(secret);
    expect([early.status, await early.json()]).toEqual([200, { status: 'not-applied' }]);
  });
});
