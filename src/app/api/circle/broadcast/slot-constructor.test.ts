import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';
import { SIGNATURE_HEADER, signatureHeader } from '@/lib/updates/publish-auth';
import { sendAccountReads } from '@/lib/circle/account-reads';

const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => ({ rpc: fake.rpc }) }));
vi.mock('@/lib/circle/account-reads', () => ({ sendAccountReads: vi.fn() }));
const secret = 'fixture-only-secret-of-at-least-32-characters';
function call() {
  const body = JSON.stringify({ kind: 'morning', audience: 'accounts' });
  return POST(new NextRequest('http://lyra.test/api/circle/broadcast', { method: 'POST', body,
    headers: { [SIGNATURE_HEADER]: signatureHeader(secret, Math.floor(Date.now() / 1000), body) } }));
}
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it('passes a real destination-slot constructor to account reads; echo grants, conflict and missing token refuse', async () => {
  vi.stubEnv('UPDATES_PUBLISH_SECRET', secret);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fixture.invalid');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fixture-only');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'fixture-only');
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fixture-key-of-at-least-32-characters');
  const tokens: Array<string | null> = [];
  vi.mocked(sendAccountReads).mockImplementation(async (_now, io) => {
    tokens.push(await io.destinationSlots!.reserve('12345', '2026-12-30', 'morning'));
    return { status: 'sent', delivered: 0 } as never;
  });
  fake.rpc.mockImplementation(async (_name: string, args: { p_token: string }) => ({ data: args.p_token, error: null }));
  expect((await call()).status).toBe(200);
  fake.rpc.mockResolvedValueOnce({ data: null, error: { code: '23505' } });
  expect((await call()).status).toBe(200);
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', '');
  expect((await call()).status).toBe(200);
  expect(tokens[0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(tokens.slice(1)).toEqual([null, null]);
  expect(fake.rpc).toHaveBeenCalledWith('reserve_circle_destination_slot', expect.objectContaining({ p_slot: 'morning' }));
});
