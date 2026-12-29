/** A refused reader alert is still eligible for an hour. A saved mute must retire it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dispatchNotificationEvent, sweepNotifications } from '../dispatch';
import { baseTables, fakeSupabase, FakeQuery } from './fake-supabase';

const service = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => service.client }));

const at = (minute: number) => new Date(Date.parse('2026-12-24T02:00:00Z') + minute * 60_000);
const crossing = (level: number, minute = 0) => ({
  userId: 'u1', type: 'watchlist_price_move' as const, title: 'NVDA crossed your level',
  body: 'Synthetic crossing', symbol: 'NVDA', relevanceScore: 90,
  dedupeKey: 'reader_level:NVDA:above:' + level.toFixed(2) + ':2026-12-24', now: at(minute),
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(0));
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'fixture');
});

afterEach(() => {
  service.client = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function setup() {
  const tables = baseTables();
  tables.notification_channels = [{ id: 'ch-1', user_id: 'u1', channel_type: 'telegram', destination: '4242', is_active: true, is_verified: true }];
  tables.telegram_chat_proofs = [{ chat_id: '4242', user_id: 'u1' }];
  const prefs = { user_id: 'u1', quiet_hours_enabled: false, timezone: 'Australia/Sydney',
    telegram_enabled: true, min_signal_score: 40, alert_mode: 'live', mute_all: false };
  tables.user_alert_preferences = [prefs];
  const db = fakeSupabase(tables);
  service.client = db;
  const transport = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }), { status: 200 }));
  vi.stubGlobal('fetch', transport);
  const sweeps = async (minute: number) => {
    vi.setSystemTime(at(minute));
    const runs = await Promise.all([1, 2].map(() => sweepNotifications(db, at(minute), { retriesOnly: true })));
    return runs.map(run => run.retried).sort();
  };
  const refuse = async () => {
    transport.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error_code: 429, description: 'Too Many Requests' }), { status: 429 }));
    const first = await dispatchNotificationEvent(db, crossing(120));
    expect(first.deliveredChannels).not.toContain('telegram');
    expect(transport).toHaveBeenCalledTimes(1);
    const failed = tables.notification_deliveries.find(d => d.channel === 'telegram' && d.status === 'failed');
    expect(failed?.error_message).toMatch(/^\[refused_retry\]/);
    expect(tables.notification_deliveries.filter(d => d.status === 'sent')).toHaveLength(0);
  };
  return { db, tables, transport, prefs, sweeps, refuse };
}

it.each([
  { mute_all: true },
  { muted_until: at(15).toISOString() },
  { alert_mode: 'muted' },
  { muted_symbols: ['NVDA'] },
  { level_alerts: false },
  { mute_all: true, min_signal_score: 95 },
  { level_alerts: false, min_signal_score: 95 },
])('does not replay a refused crossing after a sweep observes %j', async setting => {
  const { db, tables, transport, prefs, sweeps, refuse } = setup();
  await refuse();
  tables.user_alert_preferences = [{ ...prefs, ...setting }];
  expect(await sweeps(10)).toEqual([0, 0]);
  tables.user_alert_preferences = [prefs];
  expect(await sweeps(20)).toEqual([0, 0]);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(tables.notification_deliveries.filter(d => d.status === 'suppressed')).toHaveLength(1);
  expect(tables.notification_deliveries.filter(d => d.status === 'failed')).toHaveLength(1);
  const fresh = await dispatchNotificationEvent(db, crossing(121, 21));
  expect(fresh.deliveredChannels).toContain('telegram');
  expect(transport).toHaveBeenCalledTimes(2);
  expect(tables.notification_deliveries.filter(d => d.status === 'sent')).toHaveLength(1);
});

it('keeps a refused crossing for one retry after quiet hours', async () => {
  const { tables, prefs, transport, sweeps, refuse } = setup();
  await refuse();
  tables.user_alert_preferences = [{ ...prefs, quiet_hours_enabled: true, quiet_start: '13:00', quiet_end: '13:15' }];
  expect(await sweeps(10)).toEqual([0, 0]);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(await sweeps(20)).toEqual([0, 1]);
  expect(transport).toHaveBeenCalledTimes(2);
});

it('never retries an uncertain delivery, even if the reader later re-enables alerts', async () => {
  const { db, tables, prefs, transport, sweeps } = setup();
  transport.mockRejectedValueOnce(new TypeError('unknown outcome'));
  await dispatchNotificationEvent(db, crossing(130));
  expect(tables.notification_deliveries.find(d => d.status === 'failed')?.error_message).toMatch(/^\[unknown\]/);
  tables.user_alert_preferences = [{ ...prefs, mute_all: true }];
  expect(await sweeps(10)).toEqual([0, 0]);
  tables.user_alert_preferences = [prefs];
  expect(await sweeps(20)).toEqual([0, 0]);
  expect(transport).toHaveBeenCalledTimes(1);
});

it('reports a failed suppression write without sending and retires the alert when storage recovers', async () => {
  const { db, tables, prefs, transport, sweeps, refuse } = setup();
  await refuse();
  tables.user_alert_preferences = [{ ...prefs, mute_all: true }];
  const blocked = vi.spyOn(FakeQuery.prototype, 'insert').mockImplementationOnce(() => {
    throw new Error('fixture storage unavailable');
  });
  const failed = await sweepNotifications(db, at(10), { retriesOnly: true });
  expect(failed.errors).toHaveLength(1);
  expect(failed.errors[0]).toContain('fixture storage unavailable');
  blocked.mockRestore();
  expect(await sweeps(11)).toEqual([0, 0]);
  tables.user_alert_preferences = [prefs];
  expect(await sweeps(20)).toEqual([0, 0]);
  expect(transport).toHaveBeenCalledTimes(1);
});

function unreadable(db: ReturnType<typeof fakeSupabase>) {
  return {
    from(table: string) {
      const query = db.from(table);
      if (table === 'user_alert_preferences') {
        Object.assign(query, { maybeSingle: async () => ({ data: null, error: { message: 'private database detail' } }) });
      }
      return query;
    },
  };
}

it('distinguishes a missing preference row from a read failure before claiming a crossing', async () => {
  const { db, tables, transport } = setup();
  const first = await dispatchNotificationEvent(unreadable(db), crossing(120));
  expect(first).toMatchObject({ ok: false, errors: ['Notification preferences read unavailable'] });
  expect(tables.notification_events).toHaveLength(0);
  expect(transport).not.toHaveBeenCalled();
  tables.user_alert_preferences = [];
  expect((await dispatchNotificationEvent(db, crossing(120))).deliveredChannels).toContain('telegram');
  expect(transport).toHaveBeenCalledTimes(1);
});

it('leaves the refused retry unclaimed until it can read the saved mute', async () => {
  const { db, tables, prefs, transport, refuse, sweeps } = setup();
  await refuse();
  tables.user_alert_preferences = [{ ...prefs, mute_all: true }];
  const read = await sweepNotifications(unreadable(db), at(10), { retriesOnly: true });
  expect(read.retried).toBe(0);
  expect(read.errors).toHaveLength(1);
  expect(read.errors[0]).toContain('preferences read unavailable');
  expect(read.errors[0]).not.toContain('private database detail');
  expect(tables.notification_deliveries.some(d => String(d.idempotency_key).endsWith(':retry1'))).toBe(false);
  expect(await sweeps(11)).toEqual([0, 0]);
  expect(tables.notification_deliveries.filter(d => d.status === 'suppressed')).toHaveLength(1);
  tables.user_alert_preferences = [prefs];
  expect(await sweeps(20)).toEqual([0, 0]);
  expect(transport).toHaveBeenCalledTimes(1);
});

it('keeps held levels through an outage and retires a mute masked by a higher score floor', async () => {
  const { db, tables, prefs, transport } = setup();
  tables.user_alert_preferences = [{ ...prefs, quiet_hours_enabled: true, quiet_start: '13:00', quiet_end: '13:05' }];
  await dispatchNotificationEvent(db, crossing(120));
  expect(tables.notification_deliveries.filter(d => d.status === 'held')).toHaveLength(1);
  const failed = await sweepNotifications(unreadable(db), at(7));
  expect(failed.errors[0]).toContain('preferences read unavailable');
  expect(tables.notification_deliveries.filter(d => d.status === 'held')).toHaveLength(1);
  tables.user_alert_preferences = [{ ...prefs, min_signal_score: 95, muted_symbols: ['NVDA'] }];
  await sweepNotifications(db, at(10));
  expect(tables.notification_deliveries.find(d => d.channel === 'held')).toMatchObject({
    status: 'suppressed', error_message: 'muted symbol',
  });
  tables.user_alert_preferences = [prefs];
  await sweepNotifications(db, at(20));
  expect(transport).not.toHaveBeenCalled();
});

it('retains the immediate safety route during a returned preference error', async () => {
  const { db, transport } = setup();
  const result = await dispatchNotificationEvent(unreadable(db), {
    userId: 'u1', type: 'risk_blocked', title: 'Risk check', body: 'Fixture', now: at(0),
  });
  expect(result.deliveredChannels).toContain('telegram');
  expect(transport).toHaveBeenCalledTimes(1);
});
