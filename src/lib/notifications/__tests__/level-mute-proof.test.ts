/** Offline replay of frozen crossing 0. Saves and sweep share one in-memory preference row. */
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/notifications/route';
import { dispatchNotificationEvent, sweepNotifications } from '../dispatch';
import * as telegram from '../telegram';
import type { DeliveryRecord } from '../types';
import { baseTables, fakeSupabase } from './fake-supabase';

const service = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => service.db,
  createSupabaseServiceClient: () => service.db,
}));
vi.mock('@/lib/messaging/ledger', () => ({ countSend: async () => true, typeForNotification: () => 'alert', record: async () => true }));
vi.mock('@/lib/messaging/log', () => ({ logSend: async () => undefined }));

afterEach(() => {
  service.db = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(['muted', 'unchanged', 'between sweeps', 'other symbol', 'safety'] as const)('checks a saved level and retry claim for %s', async mode => {
  const start = Date.parse('2026-12-23T20:00:00Z');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  const forbidden = vi.fn(async () => { throw new Error('unexpected network'); });
  vi.stubGlobal('fetch', forbidden);
  const tables = baseTables();
  tables.user_alert_preferences = [{ user_id: 'u1', telegram_enabled: true, quiet_hours_enabled: false, alert_mode: 'live' }];
  tables.notification_channels = [{ id: 'ch-1', user_id: 'u1', channel_type: 'telegram', destination: '4242', is_active: true, is_verified: true }];
  const proof = [{ user_id: 'u1', chat_id: '4242' }];
  tables.telegram_chat_proofs = proof;
  const db = Object.assign(fakeSupabase(tables), { auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } });
  service.db = db;
  const save = async (muted: boolean) => {
    const symbol = mode === 'other symbol' ? 'OTHER' : 'NVDA';
    const preferences = { mutedSymbols: muted ? [' ' + symbol.toLowerCase() + ' '] : [], levelAlerts: true, muteAll: false };
    const response = await PATCH(new NextRequest('http://localhost/api/notifications', {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preferences }),
    }));
    expect(response.status).toBe(200);
    expect(tables.user_alert_preferences).toMatchObject([{ user_id: 'u1', muted_symbols: muted ? [symbol] : [], level_alerts: true }]);
  };
  const sweep = async (minute: number) => {
    vi.setSystemTime(start + minute * 60_000);
    const run = () => sweepNotifications(db, new Date(), { retriesOnly: true });
    const runs = await Promise.all([run(), run()]);
    expect(runs.flatMap(r => r.errors)).toEqual([]);
    return runs.map(r => r.retried).sort();
  };
  let calls = 0;
  const sink = vi.spyOn(telegram, 'sendTelegramMessage').mockImplementation(async (chat, _text, key, opts): Promise<DeliveryRecord> => {
    const base = { id: key, eventId: opts?.eventId ?? '', userId: opts?.userId ?? '', destination: chat,
      channel: 'telegram' as const, attempt: key.endsWith(':retry1') ? 2 : 1, createdAt: new Date().toISOString() };
    return ++calls === 1 ? { ...base, status: 'failed', failureKind: 'refused_retry', errorMessage: 'synthetic refusal' } : { ...base, status: 'sent' };
  });
  const crossing = { userId: 'u1', type: mode === 'safety' ? 'risk_blocked' as const : 'watchlist_price_move' as const, title: 'NVDA: your level', body: 'Synthetic crossing',
    symbol: 'NVDA', relevanceScore: 100, dedupeKey: 'reader_level:NVDA:above:100.00:2026-12-23' };
  const muted = mode === 'muted' || mode === 'between sweeps';
  await save(false);
  const first = await dispatchNotificationEvent(db, crossing);
  expect(tables.notification_deliveries).toMatchObject([{ event_id: first.eventId, status: 'failed' }]);
  const between = mode !== 'muted' && mode !== 'unchanged';
  if (!between) tables.telegram_chat_proofs = [];
  vi.setSystemTime(start + 60_000);
  await save(mode !== 'unchanged');
  if (between) {
    vi.setSystemTime(start + 2 * 60_000);
    await save(false);
  } else {
    expect(await sweep(5)).toEqual([0, 0]);
  }
  expect(sink).toHaveBeenCalledOnce();
  const suppressed = tables.notification_deliveries.filter(d => d.status === 'suppressed');
  expect(suppressed.map(d => d.error_message)).toEqual(muted ? ['muted symbol'] : []);
  tables.telegram_chat_proofs = proof;
  if (!between) await save(false);
  expect(await sweep(10)).toEqual(muted ? [0, 0] : [0, 1]);
  expect(await sweep(15)).toEqual([0, 0]);
  expect(await dispatchNotificationEvent(db, crossing)).toMatchObject({ eventId: first.eventId, deduped: true });
  expect(tables.notification_events).toHaveLength(1);
  expect(sink).toHaveBeenCalledTimes(muted ? 1 : 2);
  vi.setSystemTime(start + 21 * 3_600_000);
  const fresh = await dispatchNotificationEvent(db, { ...crossing, type: 'watchlist_price_move', dedupeKey: 'reader_level:NVDA:below:100.00:2026-12-24' });
  expect(fresh.deliveredChannels).toEqual(['telegram']);
  expect(tables.notification_events).toHaveLength(2);
  expect(sink).toHaveBeenCalledTimes(muted ? 2 : 3);
  expect(forbidden).not.toHaveBeenCalled();
});
