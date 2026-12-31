/** Ordinary alert retries with a fictional store and transport. */
import { afterEach, expect, it, vi } from 'vitest';
import { sweepNotifications } from '../dispatch';
import { baseTables, eventRow, fakeSupabase } from './fake-supabase';

const made = new Date('2026-12-24T02:00:00Z'); // Sydney 1pm, outside quiet hours
const at = (minutes: number) => new Date(made.getTime() + minutes * 60_000);
const failed = (id: string, type: string, extra = {}) => {
  const tables = baseTables();
  tables.notification_events.push(eventRow(id, { type, created_at: made.toISOString(), ...extra }));
  tables.notification_deliveries.push({ event_id: id, user_id: 'u1', channel: 'slack', status: 'failed',
    error_message: '[refused_retry] slack 429', idempotency_key: `${id}:slack:ch-1`, created_at: made.toISOString() });
  return tables;
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each([
  ['signal global', 'signal_alert', { mute_all: true }, {}],
  ['signal symbol', 'signal_alert', { muted_symbols: ['NVDA'] }, { related_entity_type: 'symbol', related_entity_id: 'NVDA' }],
  ['signal theme', 'signal_alert', { muted_themes: ['chips'] }, { related_entity_type: 'theme', related_entity_id: 'chips' }],
  ['plain watched name', 'watchlist_price_move', { muted_symbols: ['NVDA'] }, { related_entity_type: 'symbol', related_entity_id: 'NVDA', dedupe_key: 'watchlist:NVDA:move' }],
])('retires a confirmed ordinary refusal after %s mute; restore cannot replay it', async (_, type, mute, extra) => {
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  const tables = failed(`evt-${String(_).replaceAll(' ', '-')}`, type, extra);
  const original = { ...tables.user_alert_preferences[0], alert_mode: 'live' };
  tables.user_alert_preferences = [{ ...original, ...mute }];
  const transport = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', transport);
  const muted = await sweepNotifications(fakeSupabase(tables), at(10), { retriesOnly: true });
  expect(muted.retried).toBe(0);
  expect(transport).not.toHaveBeenCalled();
  expect(tables.notification_deliveries.some(row => row.status === 'suppressed' && String(row.idempotency_key).endsWith(':retry1'))).toBe(true);
  tables.user_alert_preferences = [original];
  expect((await sweepNotifications(fakeSupabase(tables), at(20), { retriesOnly: true })).retried).toBe(0);
  expect(transport).not.toHaveBeenCalled();
  expect(tables.notification_deliveries.find(row => row.status === 'failed')?.error_message).toContain('refused_retry');
});

it('defers during quiet hours without retiring a valid refusal, then retries once after quiet hours', async () => {
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  const tables = failed('evt-quiet', 'signal_alert');
  tables.user_alert_preferences = [{ ...tables.user_alert_preferences[0], alert_mode: 'live',
    timezone: 'Australia/Sydney', quiet_hours_enabled: true, quiet_start: '13:00', quiet_end: '13:20' }];
  const transport = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', transport);
  expect((await sweepNotifications(fakeSupabase(tables), at(10), { retriesOnly: true })).retried).toBe(0);
  expect(tables.notification_deliveries.some(row => row.status === 'suppressed')).toBe(false);
  expect(transport).not.toHaveBeenCalled();
  expect((await sweepNotifications(fakeSupabase(tables), at(25), { retriesOnly: true })).retried).toBe(1);
  expect((await sweepNotifications(fakeSupabase(tables), at(26), { retriesOnly: true })).retried).toBe(0);
  expect(transport).toHaveBeenCalledTimes(1);
});
