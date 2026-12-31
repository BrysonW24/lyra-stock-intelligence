/**
 * POST /api/notifications/telegram/pair. The screen takes its button away on `unavailable`, so that is said only of
 * a server that cannot connect anyone, never of one check that failed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ error: null as { code?: string } | null, service: true, user: 0 }));

vi.mock('@/lib/supabase/server', () => ({
  // A new person each time, so the limit on attempts never answers for the route.
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: `u${(db.user += 1)}` } } }) } }),
  createSupabaseServiceClient: () =>
    db.service ? { from: () => ({ select: () => ({ limit: async () => ({ data: [], error: db.error }) }), insert: async () => ({ error: null }) }) } : null,
}));

import { POST } from '../telegram/pair/route';

const answer = async () => {
  const response = await POST();
  return { status: response.status, ...((await response.json()) as { ok: boolean; unavailable?: boolean; url?: string }) };
};

beforeEach(() => {
  Object.assign(db, { error: null, service: true });
  vi.stubEnv('TELEGRAM_BOT_USERNAME', 'lyra_test_bot');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'test-secret');
});
afterEach(() => vi.unstubAllEnvs());

describe('connecting Telegram', () => {
  it('answers with a link to the bot', async () => {
    const made = await answer();
    expect(made).toMatchObject({ status: 200, ok: true });
    expect(made.url).toMatch(/^https:\/\/t\.me\/lyra_test_bot\?start=/);
  });

  it('says unavailable with no bot, no service key, or a table that is not there yet', async () => {
    db.error = { code: 'PGRST205' };
    expect(await answer()).toMatchObject({ status: 503, ok: false, unavailable: true });
    Object.assign(db, { error: null, service: false });
    expect(await answer()).toMatchObject({ status: 503, ok: false, unavailable: true });
    db.service = true;
    vi.stubEnv('TELEGRAM_BOT_USERNAME', '');
    expect(await answer()).toMatchObject({ status: 503, ok: false, unavailable: true });
  });

  it('does not say unavailable when one read of the database failed', async () => {
    db.error = { code: '57014' };
    const failed = await answer();
    expect(failed).toMatchObject({ status: 503, ok: false });
    expect(failed).not.toHaveProperty('unavailable');
  });
});
