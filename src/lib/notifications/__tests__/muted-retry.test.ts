/** A refused reader alert is still eligible for an hour. A saved mute must retire it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dispatchNotificationEvent, sweepNotifications } from '../dispatch';
import { baseTables, eventRow, fakeSupabase, FakeQuery } from './fake-supabase';
import * as telegram from '../telegram';
import * as ledger from '@/lib/messaging/ledger';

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

it.each([
  { zone: 'Australia/Sydney', release: 15, outcome: 'sent' },
  { zone: 'Australia/Adelaide', release: 45, outcome: 'sent' },
  { zone: 'Australia/Adelaide', release: 45, outcome: 'failed' },
])('uses the latest quiet-hours boundary in $zone for a $outcome retry', async ({ zone, release, outcome }) => {
  const { db, prefs, tables, transport } = setup();
  const eventId = '30000000-0000-4000-8000-000000000003';
  const key = eventId + ':telegram:ch-1';
  const alert = crossing(120);
  tables.notification_events.push({
    id: eventId, user_id: 'u1', type: alert.type, title: alert.title, body: alert.body,
    dedupe_key: alert.dedupeKey, relevance_score: alert.relevanceScore, created_at: at(0).toISOString(),
  });
  tables.notification_deliveries.push({
    event_id: eventId, user_id: 'u1', channel: 'telegram', destination: '4242', status: 'failed',
    idempotency_key: key, error_message: '[refused_retry] telegram sendMessage 429', created_at: at(0).toISOString(),
  });
  vi.spyOn(await import('@/lib/messaging/ledger'), 'countSend').mockResolvedValue(true);
  const sink = vi.spyOn(await import('../telegram'), 'sendTelegramMessage').mockImplementation(async (chat) => ({
    id: 'attempt', eventId, userId: 'u1', channel: 'telegram' as const, destination: chat,
    attempt: 2, createdAt: new Date().toISOString(),
    ...(outcome === 'sent' ? { status: 'sent' as const, providerMessageId: '9' }
      : { status: 'failed' as const, failureKind: 'refused_retry' as const, errorMessage: 'synthetic refusal' }),
  }));
  const windowPrefs = { ...prefs, quiet_hours_enabled: true, quiet_start: '12:30', quiet_end: '13:15' };
  tables.user_alert_preferences = [windowPrefs];
  const pair = async (minute: number) => {
    vi.setSystemTime(at(minute));
    const run = () => sweepNotifications(db, at(minute), { retriesOnly: true });
    const runs = await Promise.all([run(), run()]);
    return { retried: runs.map(r => r.retried).sort(), errors: runs.flatMap(r => r.errors).length };
  };
  const deferred = async (minute: number) => {
    expect(await pair(minute)).toEqual({ retried: [0, 0], errors: 0 });
    expect(sink).not.toHaveBeenCalled();
    expect(tables.notification_deliveries).toHaveLength(1);
  };
  // 02:14 UTC is 13:14 Sydney. At 02:15 Sydney exits quiet hours, Adelaide is still at 12:45.
  await deferred(14);
  tables.user_alert_preferences = [{ ...windowPrefs, timezone: zone }];
  if (release === 45) {
    await deferred(15);
    await deferred(44);
  }
  expect(await pair(release)).toEqual(outcome === 'sent'
    ? { retried: [0, 1], errors: 0 } : { retried: [0, 0], errors: 1 });
  expect(await pair(release + 1)).toEqual({ retried: [0, 0], errors: 0 });
  expect(sink.mock.calls.map(([chat, , attemptKey]) => [chat, attemptKey])).toEqual([['4242', key + ':retry1']]);
  expect(tables.notification_deliveries.filter(d => d.status === 'retrying')).toHaveLength(1);
  expect(tables.notification_deliveries.filter(d => d.idempotency_key === key + ':retry1').map(d => d.status))
    .toEqual([outcome]);
  expect(transport).not.toHaveBeenCalled();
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

async function ownerReplay(eventOwner: string) {
  const { db, tables, prefs, transport } = setup();
  const eventId = '20000000-0000-4000-8000-000000000002';
  const key = eventId + ':telegram:ch-1';
  // Put a second owner first to catch reads which accidentally select the first row.
  tables.user_alert_preferences.unshift({ ...prefs, user_id: 'u2', mute_all: true });
  tables.notification_channels.unshift({
    id: 'ch-2', channel_type: 'telegram', user_id: 'u2', destination: '8181', is_active: true, is_verified: true,
  });
  tables.telegram_chat_proofs.unshift({ user_id: 'u2', chat_id: '8181' });
  const alert = crossing(120);
  tables.notification_events.push({
    id: eventId, user_id: eventOwner, type: alert.type, title: alert.title, body: alert.body,
    dedupe_key: alert.dedupeKey, relevance_score: alert.relevanceScore, created_at: at(0).toISOString(),
  });
  tables.notification_deliveries.push({
    event_id: eventId, user_id: 'u1', channel: 'telegram', destination: '4242', status: 'failed',
    idempotency_key: key, error_message: '[refused_retry] telegram sendMessage 429', created_at: at(0).toISOString(),
  });
  vi.spyOn(await import('@/lib/messaging/ledger'), 'countSend').mockResolvedValue(true);
  const sink = vi.spyOn(await import('../telegram'), 'sendTelegramMessage').mockImplementation(async (chat, _text, _key, options) => ({
    id: 'attempt', eventId, userId: options?.userId ?? 'missing', channel: 'telegram' as const, destination: chat,
    status: 'sent' as const, providerMessageId: '9', attempt: 2, createdAt: new Date().toISOString(),
  }));
  const observed = () => ({
    claims: tables.notification_deliveries.filter(d => d.status === 'retrying' || d.status === 'suppressed')
      .map(d => [d.user_id, d.status]),
    attempts: sink.mock.calls.map(([chat, , attemptKey, options]) => [chat, attemptKey, options?.userId]),
    sent: tables.notification_deliveries.filter(d => d.status === 'sent').map(d => [d.user_id, d.destination]),
  });
  const sweep = async (client: typeof db, minute: number) => {
    vi.setSystemTime(at(minute));
    return sweepNotifications(client, at(minute), { retriesOnly: true });
  };
  return { db, tables, transport, key, observed, sweep };
}

it('leaves no claim on unreadable preferences and retries only the right owner after recovery', async () => {
  const { db, tables, transport, key, observed, sweep } = await ownerReplay('u1');
  const failed = await sweep(unreadable(db), 5);
  expect(failed.errors).toHaveLength(1);
  expect(failed.errors[0]).toContain('preferences read unavailable');
  expect(failed.errors[0]).not.toContain('private database detail');
  expect(observed()).toEqual({ claims: [], attempts: [], sent: [] });
  expect(tables.notification_deliveries).toHaveLength(1);
  const runs = await Promise.all([sweep(db, 10), sweep(db, 10)]);
  expect(runs.flatMap(run => run.errors)).toEqual([]);
  expect(runs.map(run => run.retried).sort()).toEqual([0, 1]);
  expect((await sweep(db, 20)).retried).toBe(0);
  expect(observed()).toEqual({
    claims: [['u1', 'retrying']], attempts: [['4242', key + ':retry1', 'u1']], sent: [['u1', '4242']],
  });
  expect(transport).not.toHaveBeenCalled();
});

it('never claims or sends another owner’s event using the failed row’s unrelated channel', async () => {
  const { db, transport, observed, sweep } = await ownerReplay('u2');
  await sweep(db, 5);
  await sweep(db, 10);
  expect(observed()).toEqual({ claims: [], attempts: [], sent: [] });
  expect(transport).not.toHaveBeenCalled();
});

it.each(['mismatch', 'rightful'] as const)('uses the stored reader even when both opt in and records are reordered (%s)', async variant => {
  const { db, tables, transport, key, observed, sweep } = await ownerReplay('u2');
  tables.user_alert_preferences.forEach(row => { row.mute_all = false; });
  tables.user_alert_preferences.reverse();
  tables.notification_channels.reverse();
  tables.telegram_chat_proofs.reverse();
  const rightful = variant === 'rightful';
  const original = key.replace('ch-1', 'ch-2');
  if (rightful) {
    Object.assign(tables.notification_deliveries[0], {
      user_id: 'u2', destination: '8181', idempotency_key: original,
    });
  }
  const runs = await Promise.all([sweep(db, 5), sweep(db, 5)]);
  expect(runs.flatMap(run => run.errors)).toEqual([]);
  expect((await sweep(db, 10)).retried).toBe(0);
  expect(observed()).toEqual(rightful ? {
    claims: [['u2', 'retrying']], attempts: [['8181', original + ':retry1', 'u2']], sent: [['u2', '8181']],
  } : { claims: [], attempts: [], sent: [] });
  expect(runs.map(run => run.retried).sort()).toEqual(rightful ? [0, 1] : [0, 0]);
  expect(transport).not.toHaveBeenCalled();
});

it.each(['first', 'last'] as const)('retains the rightful retry when the mismatched row sorts %s', async order => {
  const { db, tables, transport, key, observed, sweep } = await ownerReplay('u2');
  tables.user_alert_preferences.forEach(row => { row.mute_all = false; });
  const unrelated = tables.notification_deliveries[0];
  const original = key.replace('ch-1', 'ch-2');
  const rightful = { ...unrelated, user_id: 'u2', destination: '8181', idempotency_key: original };
  const rows = order === 'first' ? [unrelated, rightful] : [rightful, unrelated];
  tables.notification_deliveries = rows.map((row, i) => ({ ...row, created_at: at(i).toISOString() }));
  const runs = await Promise.all([sweep(db, 5), sweep(db, 5)]);
  expect(runs.flatMap(run => run.errors)).toEqual([]);
  expect((await sweep(db, 10)).retried).toBe(0);
  expect(observed()).toEqual({
    claims: [['u2', 'retrying']], attempts: [['8181', original + ':retry1', 'u2']], sent: [['u2', '8181']],
  });
  expect(runs.map(run => run.retried).sort()).toEqual([0, 1]);
  expect(transport).not.toHaveBeenCalled();
});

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

for (const mode of ['on', 'off', undefined] as const) {
  const label = mode ?? 'unset';
  it.each(['timeout', 'server', 'blocked'] as const)(
    'does not replay a %s price alert with recovery ' + label,
    async outcome => {
      vi.stubEnv('DELIVERY_RECOVERY', mode);
      const { db, tables, transport, sweeps } = setup();
      if (outcome === 'timeout') transport.mockRejectedValueOnce(new Error('response timed out'));
      else {
        const status = outcome === 'server' ? 503 : 403;
        transport.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error_code: status }), { status }));
      }
      const result = await dispatchNotificationEvent(db, crossing(120));
      expect(result.eventId).toBeTruthy();
      expect(tables.notification_deliveries.filter(d => d.status === 'failed')).toHaveLength(1);
      expect(await sweeps(5)).toEqual([0, 0]);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(tables.notification_deliveries.some(d => String(d.idempotency_key).endsWith(':retry1'))).toBe(false);
    },
  );

  it('retries a confirmed temporary refusal at most once with recovery ' + label, async () => {
    vi.stubEnv('DELIVERY_RECOVERY', mode);
    const { refuse, sweeps, transport } = setup();
    await refuse();
    expect(await sweeps(60)).toEqual([0, 1]);
    expect(await sweeps(60)).toEqual([0, 0]);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it.each(['missing time', 'invalid time', 'future refusal', 'before event', 'no proof', 'no destination'] as const)(
    'holds a crossing with %s and recovery ' + label,
    async reason => {
      vi.stubEnv('DELIVERY_RECOVERY', mode);
      const { refuse, sweeps, tables, transport } = setup();
      await refuse();
      const original = tables.notification_deliveries.find(d => d.status === 'failed')!;
      if (reason === 'missing time') original.created_at = null;
      if (reason === 'invalid time') original.created_at = 'unreadable';
      if (reason === 'future refusal') original.created_at = at(30).toISOString();
      if (reason === 'before event') original.created_at = at(-1).toISOString();
      if (reason === 'no proof') tables.telegram_chat_proofs = [];
      if (reason === 'no destination') original.destination = null;
      expect(await sweeps(10)).toEqual([0, 0]);
      expect(transport).toHaveBeenCalledOnce();
      expect(tables.notification_deliveries).toHaveLength(1);
    },
  );

  it.each(['legacy', 'late', 'absent', 'future', 'invalid'] as const)(
    'withholds a %s retry with recovery ' + label,
    async reason => {
      vi.stubEnv('DELIVERY_RECOVERY', mode);
      const { refuse, sweeps, tables, transport } = setup();
      await refuse();
      const original = tables.notification_deliveries.find(d => d.status === 'failed')!;
      if (reason === 'legacy') original.error_message = 'telegram sendMessage 429';
      if (reason === 'absent') tables.notification_events[0].created_at = null;
      if (reason === 'future') tables.notification_events[0].created_at = at(59).toISOString();
      if (reason === 'invalid') tables.notification_events[0].created_at = 'unreadable';
      expect(await sweeps(reason === 'late' ? 61 : 10)).toEqual([0, 0]);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
}

// Start from the same confirmed refusal in every mode. A later sweep can run with
// different settings from the writer. The ordinary sweep also runs with recovery off.
for (const mode of ['on', 'off', undefined] as const) {
  it.each([
    { minute: 10, stock: 'nvda', reason: 'muted all' },
    { minute: 15, stock: 'nvda', reason: 'muted symbol' },
    { minute: 15, stock: 'OTHER', reason: null },
  ])(`observes snooze and stock consent with recovery ${mode ?? 'unset'} at $minute for $stock`, async ({ minute, stock, reason }) => {
    vi.stubEnv('DELIVERY_RECOVERY', mode);
    const { db, tables, prefs, transport } = setup();
    const eventId = '10000000-0000-4000-8000-000000000001';
    const originalKey = eventId + ':telegram:ch-1';
    const alert = crossing(120);
    tables.notification_events.push(eventRow(eventId, {
      type: alert.type, dedupe_key: alert.dedupeKey, symbol: alert.symbol,
      related_entity_type: 'symbol', related_entity_id: alert.symbol, created_at: at(0).toISOString(),
    }));
    tables.notification_deliveries.push({
      event_id: eventId, user_id: 'u1', channel: 'telegram', destination: '4242', status: 'failed',
      error_message: '[refused_retry] telegram sendMessage 429', idempotency_key: originalKey,
      created_at: at(0).toISOString(),
    });
    tables.user_alert_preferences = [{ ...prefs, muted_until: at(15).toISOString(), muted_symbols: [stock] }];
    const sink = vi.spyOn(telegram, 'sendTelegramMessage').mockImplementation(async (chat) => ({
      id: 'attempt', eventId, userId: 'u1', channel: 'telegram' as const, destination: chat,
      status: 'sent' as const, providerMessageId: '9', attempt: 2, createdAt: new Date().toISOString(),
    }));
    vi.spyOn(ledger, 'countSend').mockResolvedValue(true);
    const pair = async (when: number) => {
      vi.setSystemTime(at(when));
      const run = () => sweepNotifications(db, at(when), { retriesOnly: mode === 'on' });
      const results = await Promise.all([run(), run()]);
      expect(results.flatMap(r => r.errors)).toEqual([]);
      return results.map(r => r.retried).sort();
    };
    expect(await pair(minute)).toEqual(reason ? [0, 0] : [0, 1]);
    if (minute < 15) expect(await pair(15)).toEqual([0, 0]);
    tables.user_alert_preferences = [prefs];
    expect(await pair(20)).toEqual([0, 0]);
    expect(sink.mock.calls.map(([chat, , key]) => [chat, key])).toEqual(reason ? [] : [['4242', originalKey + ':retry1']]);
    expect(transport).not.toHaveBeenCalled();
    const rows = tables.notification_deliveries;
    expect(rows.filter(row => row.status === 'failed').map(row => row.idempotency_key)).toEqual([originalKey]);
    expect(rows.filter(row => row.status === 'suppressed').map(row => row.error_message)).toEqual(reason ? [reason] : []);
    expect(rows.filter(row => row.status === 'retrying')).toHaveLength(reason ? 0 : 1);
    expect(rows.filter(row => row.status === 'sent').map(row => row.idempotency_key))
      .toEqual(reason ? [] : [originalKey + ':retry1']);
  });
}

// A refusal belongs to the address that was proven when the original attempt ran.
// Exercise both channel orders as well as both creation orders for mixed histories.
for (const order of ['A first', 'B first'] as const) {
  it.each([
    'unchanged A', 'A loses proof as B joins', 'A removed', 'same ID new address',
    'no proofs', 'A proof belongs to another owner', 'event owner mismatch',
    'A no longer verified', 'stock muted then restored',
  ] as const)(`checks original Telegram consent (${order}): %s`, async scenario => {
    const { db, tables, prefs, transport } = setup();
    const eventId = '40000000-0000-4000-8000-000000000004';
    const a = { ...tables.notification_channels[0], id: '50000000-0000-4000-8000-000000000001', destination: '1001' };
    const b = { ...a, id: '50000000-0000-4000-8000-000000000002', destination: '2002' };
    const key = eventId + ':telegram:' + a.id;
    const alert = crossing(120);
    tables.notification_events.push(eventRow(eventId, {
      user_id: scenario === 'event owner mismatch' ? 'u2' : 'u1',
      type: alert.type, symbol: alert.symbol, dedupe_key: alert.dedupeKey, created_at: at(0).toISOString(),
    }));
    const refused = {
      event_id: eventId, user_id: 'u1', channel: 'telegram', status: 'failed', destination: a.destination,
      idempotency_key: key, error_message: '[refused_retry] telegram sendMessage 429',
      created_at: at(order === 'A first' ? 0 : 1).toISOString(),
    };
    tables.notification_deliveries.push(refused);
    // Only the positive control gives B a history. The other cases have a newly linked B.
    if (scenario === 'unchanged A') {
      tables.notification_deliveries.push({
        ...refused, destination: b.destination, idempotency_key: eventId + ':telegram:' + b.id,
        error_message: '[unknown] timeout', created_at: at(order === 'A first' ? 1 : 0).toISOString(),
      });
    }
    const current = {
      ...a, destination: scenario === 'same ID new address' ? '3003' : a.destination,
      is_verified: scenario !== 'A no longer verified',
    };
    tables.notification_channels = scenario === 'A removed' ? [b] : [current, b];
    tables.telegram_chat_proofs = scenario === 'no proofs' ? [] : [{ user_id: 'u1', chat_id: b.destination }];
    if (!['no proofs', 'A loses proof as B joins', 'A removed'].includes(scenario)) {
      tables.telegram_chat_proofs.unshift({
        user_id: scenario === 'A proof belongs to another owner' ? 'u2' : 'u1', chat_id: current.destination,
      });
    }
    if (order === 'B first') {
      tables.notification_channels.reverse();
      tables.telegram_chat_proofs.reverse();
      tables.notification_deliveries.reverse();
    }
    const muted = scenario === 'stock muted then restored';
    if (muted) tables.user_alert_preferences = [{ ...prefs, muted_symbols: ['nvda'] }];
    vi.spyOn(ledger, 'countSend').mockResolvedValue(true);
    const sink = vi.spyOn(telegram, 'sendTelegramMessage').mockImplementation(async (chat, _text, _key, options) => ({
      id: 'attempt', eventId, userId: options?.userId ?? 'missing', channel: 'telegram' as const,
      destination: chat, status: 'sent' as const, providerMessageId: '9', attempt: 2, createdAt: new Date().toISOString(),
    }));
    const pair = async (minute: number) => {
      vi.setSystemTime(at(minute));
      const run = () => sweepNotifications(db, at(minute), { retriesOnly: true });
      const runs = await Promise.all([run(), run()]);
      expect(runs.flatMap(run => run.errors)).toEqual([]);
      return runs.map(run => run.retried).sort();
    };
    const first = await pair(5);
    tables.user_alert_preferences = [prefs];
    const second = await pair(10);
    const valid = scenario === 'unchanged A';
    const attempts = sink.mock.calls.map(([chat, , retryKey, options]) => [chat, retryKey, options?.userId]);
    const rows = tables.notification_deliveries;
    expect(attempts).toEqual(valid ? [['1001', key + ':retry1', 'u1']] : []);
    expect([first, second]).toEqual([valid ? [0, 1] : [0, 0], [0, 0]]);
    expect(rows.filter(row => row.status === 'retrying')).toHaveLength(valid ? 1 : 0);
    expect(rows.filter(row => row.status === 'suppressed').map(row => row.error_message))
      .toEqual(muted ? ['muted symbol'] : []);
    expect(rows.filter(row => row.status === 'sent').map(row => [row.user_id, row.destination, row.idempotency_key]))
      .toEqual(valid ? [['u1', '1001', key + ':retry1']] : []);
    expect(rows.filter(row => row.status === 'failed')).toHaveLength(valid ? 2 : 1);
    expect(transport).not.toHaveBeenCalled();
  });
}

// One owner's two proven Telegram destinations retain separate retry histories.
it.each([
  { history: 'A accepted after refusal, B still refused', acceptedA: true, expected: ['2002'] },
  { history: 'both attempts have unknown outcomes', acceptedA: false, expected: [] },
])('retries only the still-refused destination: $history', async ({ acceptedA, expected }) => {
  const { db, tables, transport } = setup();
  const eventId = '40000000-0000-4000-8000-000000000006';
  const a = { ...tables.notification_channels[0], id: '50000000-0000-4000-8000-000000000001', destination: '1001' };
  const b = { ...a, id: '50000000-0000-4000-8000-000000000002', destination: '2002' };
  tables.notification_channels = [a, b];
  tables.telegram_chat_proofs = [a, b].map(row => ({ user_id: 'u1', chat_id: row.destination }));
  const alert = crossing(120);
  tables.notification_events.push(eventRow(eventId, {
    user_id: 'u1', type: alert.type, symbol: alert.symbol, dedupe_key: alert.dedupeKey,
    created_at: at(0).toISOString(),
  }));
  for (const channel of [a, b]) tables.notification_deliveries.push({
    event_id: eventId, user_id: 'u1', channel: 'telegram', status: 'failed',
    destination: channel.destination, idempotency_key: `${eventId}:telegram:${channel.id}`,
    error_message: acceptedA ? '[refused_retry] telegram sendMessage 429' : '[unknown] timeout',
    created_at: at(0).toISOString(),
  });
  if (acceptedA) tables.notification_deliveries.push({
    event_id: eventId, user_id: 'u1', channel: 'telegram', status: 'sent',
    destination: a.destination, idempotency_key: `${eventId}:telegram:${a.id}:retry1`,
    provider_message_id: 'synthetic-a', created_at: at(2).toISOString(),
  });
  vi.spyOn(ledger, 'countSend').mockResolvedValue(true);
  const sink = vi.spyOn(telegram, 'sendTelegramMessage').mockImplementation(async (chat, _text, _key, options) => ({
    id: 'synthetic-b', eventId, userId: options?.userId ?? 'missing', channel: 'telegram' as const,
    destination: chat, status: 'sent' as const, providerMessageId: '10', attempt: 2,
    createdAt: new Date().toISOString(),
  }));
  vi.setSystemTime(at(5));
  const first = await sweepNotifications(db, at(5), { retriesOnly: true });
  const second = await sweepNotifications(db, at(6), { retriesOnly: true });
  expect([first.errors, second.errors]).toEqual([[], []]);
  expect(sink.mock.calls.map(([chat]) => chat)).toEqual(expected);
  expect([first.retried, second.retried]).toEqual([expected.length, 0]);
  expect(transport).not.toHaveBeenCalled();
});

// A future destination-scoped retry must not treat every sibling as eligible merely
// because one Telegram destination accepted its copy of the same event.
it.each([
  'B outcome unknown',
  'B has no original attempt',
  'B proof belongs to another owner',
  'B replaced under the same channel ID',
  'B already has a retry marker',
  'old channel claim exists',
  'A refusal after the sweep clock',
  'Telegram switched off despite an active channel',
] as const)('withholds an unproven sibling after A succeeded: %s', async scenario => {
  const { db, tables, transport } = setup();
  const eventId = '40000000-0000-4000-8000-000000000008';
  const a = { ...tables.notification_channels[0], id: '50000000-0000-4000-8000-000000000001', destination: '1001' };
  const b = { ...a, id: '50000000-0000-4000-8000-000000000002', destination: '2002' };
  tables.notification_channels = [a, scenario === 'B replaced under the same channel ID' ? { ...b, destination: '3003' } : b];
  tables.telegram_chat_proofs = [
    { user_id: 'u1', chat_id: a.destination },
    { user_id: scenario === 'B proof belongs to another owner' ? 'u2' : 'u1', chat_id: tables.notification_channels[1].destination },
  ];
  const alert = crossing(120);
  tables.notification_events.push(eventRow(eventId, {
    user_id: 'u1', type: alert.type, symbol: alert.symbol, dedupe_key: alert.dedupeKey,
    created_at: at(0).toISOString(),
  }));
  const original = (channel: typeof a, error: string) => ({
    event_id: eventId, user_id: 'u1', channel: 'telegram', status: 'failed',
    destination: channel.destination, idempotency_key: `${eventId}:telegram:${channel.id}`,
    error_message: error, created_at: at(0).toISOString(),
  });
  const aFailed = original(a, '[refused_retry] telegram sendMessage 429');
  if (scenario === 'A refusal after the sweep clock') aFailed.created_at = at(9).toISOString();
  if (scenario === 'Telegram switched off despite an active channel') tables.user_alert_preferences[0].telegram_enabled = false;
  tables.notification_deliveries.push(aFailed, {
    ...aFailed, status: 'sent', idempotency_key: `${aFailed.idempotency_key}:retry1`,
    provider_message_id: 'synthetic-a', created_at: at(2).toISOString(),
  });
  if (scenario !== 'B has no original attempt') tables.notification_deliveries.push(original(b,
    scenario === 'B outcome unknown' ? '[unknown] timeout' : '[refused_retry] telegram sendMessage 429'));
  if (scenario === 'B already has a retry marker') tables.notification_deliveries.push({
    ...original(b, '[refused_retry] telegram sendMessage 429'), status: 'retrying',
    idempotency_key: `${eventId}:telegram:${b.id}:retry1`, created_at: at(3).toISOString(),
  });
  if (scenario === 'old channel claim exists') tables.notification_deliveries.push({
    ...original(b, '[refused_retry] telegram sendMessage 429'), status: 'retrying',
    idempotency_key: `${eventId}:telegram:claim:retry1`, created_at: at(3).toISOString(),
  });
  vi.spyOn(ledger, 'countSend').mockResolvedValue(true);
  const sink = vi.spyOn(telegram, 'sendTelegramMessage').mockImplementation(async (chat, _text, _key, options) => ({
    id: 'unexpected', eventId, userId: options?.userId ?? 'missing', channel: 'telegram' as const,
    destination: chat, status: 'sent' as const, providerMessageId: '10', attempt: 2,
    createdAt: new Date().toISOString(),
  }));
  vi.setSystemTime(at(5));
  const runs = await Promise.all([1, 2].map(() => sweepNotifications(db, at(5), { retriesOnly: true })));
  expect(runs.flatMap(run => run.errors)).toEqual([]);
  expect(runs.map(run => run.retried)).toEqual([0, 0]);
  expect(sink).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});
