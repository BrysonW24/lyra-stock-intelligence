/** Offline, pinned sweep and fake ledger. No adapter or provider traffic. */
import { afterEach, expect, it, vi } from 'vitest';
import { buildIdempotencyKey } from '../router';
import { sweepNotifications } from '../dispatch';
import { baseTables, eventRow, fakeSupabase } from './fake-supabase';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('does not send a refused row after an old channel-wide retry claim', async () => {
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  const now = new Date('2026-12-24T02:20:00Z');
  const made = new Date('2026-12-24T02:00:00Z').toISOString();
  const t = baseTables();
  t.notification_events.push(eventRow('E', { created_at: made }));
  t.notification_deliveries.push(
    { event_id: 'E', user_id: 'u1', channel: 'slack', status: 'failed',
      idempotency_key: buildIdempotencyKey('E', 'slack') + ':ch-1', error_message: '[refused_retry] slack 429', created_at: made },
    { event_id: 'E', user_id: 'u1', channel: 'slack', status: 'retrying',
      idempotency_key: 'E:slack:claim:retry1', created_at: made },
  );
  const sink = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', sink);
  const result = await sweepNotifications(fakeSupabase(t), now, { retriesOnly: true });
  expect(result.retried).toBe(0);
  expect(sink).not.toHaveBeenCalled();
  expect(t.notification_deliveries.filter(row => row.status === 'sent')).toHaveLength(0);
});

it('a refusal without an earlier claim is eligible under the pinned legacy contract', async () => {
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  const now = new Date('2026-12-24T02:20:00Z');
  const made = new Date('2026-12-24T02:00:00Z').toISOString();
  const t = baseTables();
  expect(buildIdempotencyKey('E2', 'slack')).toBe('e2:slack');
  t.notification_events.push(eventRow('E2', { created_at: made }));
  t.notification_deliveries.push({ event_id: 'E2', user_id: 'u1', channel: 'slack', status: 'failed',
    idempotency_key: buildIdempotencyKey('E2', 'slack') + ':ch-1', error_message: '[refused_retry] slack 429', created_at: made });
  const sink = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', sink);
  expect((await sweepNotifications(fakeSupabase(t), now, { retriesOnly: true })).retried).toBe(1);
  expect(sink).toHaveBeenCalledTimes(1);
});
