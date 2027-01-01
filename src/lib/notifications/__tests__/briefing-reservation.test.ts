import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { destinationSlots } from '@/lib/circle/destination-slot';
import { dispatchNotificationEvent, sweepNotifications } from '../dispatch';
import { baseTables, fakeSupabase } from './fake-supabase';

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServiceClient: () => null }));

const NOW = new Date('2026-12-24T09:20:00Z');
const DAY = '2026-12-24';
const CHAT = '123456789';
const SLOT_KEY = 'a shared key for this test only, not a credential';
const event = {
  userId: 'u1', type: 'ai_briefing' as const, title: 'Evening briefing', body: 'The source reported a change.',
  payload: { date: DAY, slot: 'evening', opens_at: '2026-12-24T09:00:00Z' },
};

function setup(onReserve?: () => void, slot = 'evening') {
  const tables = baseTables();
  Object.assign(tables.user_alert_preferences[0], { digest_enabled: true, telegram_enabled: true, slack_enabled: false });
  tables.notification_channels = [{ id: 'telegram', user_id: 'u1', channel_type: 'telegram', destination: CHAT, is_active: true, is_verified: true }];
  tables.telegram_chat_proofs = [{ chat_id: CHAT, user_id: 'u1' }];
  const slots = new Map<string, unknown>();
  const db = {
    ...fakeSupabase(tables),
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'release_circle_destination_slot') {
        for (const [key, token] of slots) if (token === args.p_token) slots.delete(key);
        return { data: null, error: null };
      }
      expect(name).toBe('reserve_circle_destination_slot');
      expect(args.p_destination_hash).toBe(createHmac('sha256', SLOT_KEY).update(CHAT).digest('hex'));
      expect([args.p_day, args.p_slot]).toEqual([DAY, slot]);
      const key = JSON.stringify([args.p_destination_hash, args.p_day, args.p_slot]);
      if (slots.has(key)) return { data: null, error: null };
      slots.set(key, args.p_token);
      onReserve?.();
      return { data: args.p_token, error: null };
    }),
  };
  return { tables, slots, db };
}

const accepted = () => Response.json({ ok: true, result: { message_id: 45 } });
const refused = () => Response.json({ ok: false, description: 'Too many requests' }, { status: 429 });
let send: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', SLOT_KEY);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  send = vi.fn(async () => accepted());
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('shares the destination already reserved by the scheduled edition', async () => {
  const { db } = setup();
  expect(await destinationSlots(db).reserve(CHAT, DAY, 'evening')).not.toBeNull();
  const outcome = await dispatchNotificationEvent(db, event);
  expect(outcome.suppressedChannels).toContain('telegram');
  expect(send).not.toHaveBeenCalled();
});

it('allows only one overlapping dispatch and keeps the slot after an uncertain answer with recovery off', async () => {
  const { db, slots } = setup();
  vi.stubEnv('DELIVERY_RECOVERY', 'off');
  send.mockRejectedValueOnce(new Error('response lost'));
  await Promise.all([dispatchNotificationEvent(db, event), dispatchNotificationEvent(db, event)]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(slots.size).toBe(1);
  await sweepNotifications(db, NOW);
  expect(send).toHaveBeenCalledTimes(1);
});

it('retries a confirmed temporary refusal once inside the window', async () => {
  const { db, slots } = setup();
  send.mockResolvedValueOnce(refused());
  await dispatchNotificationEvent(db, event);
  expect(slots.size).toBe(0);
  await Promise.all([sweepNotifications(db, NOW), sweepNotifications(db, NOW)]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(slots.size).toBe(1);
});

it('does not retry a confirmed refusal after the send window', async () => {
  const { db } = setup();
  send.mockResolvedValueOnce(refused());
  await dispatchNotificationEvent(db, event);
  const later = new Date(NOW.getTime() + 61 * 60_000);
  vi.setSystemTime(later);
  await sweepNotifications(db, later);
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  ['Telegram switched off', (tables: ReturnType<typeof baseTables>) => { tables.user_alert_preferences[0].telegram_enabled = false; }],
  ['mute', (tables: ReturnType<typeof baseTables>) => { tables.user_alert_preferences[0].mute_all = true; }],
  ['unlink', (tables: ReturnType<typeof baseTables>) => { tables.telegram_chat_proofs.length = 0; }],
  ['quiet hours', (tables: ReturnType<typeof baseTables>) => {
    Object.assign(tables.user_alert_preferences[0], { quiet_hours_enabled: true, quiet_start: '20:15', quiet_end: '07:00', timezone: 'Australia/Sydney' });
  }],
])('rechecks %s after reservation and before Telegram', async (_, change) => {
  const { db, tables, slots } = setup(() => change(tables));
  const result = await dispatchNotificationEvent(db, event);
  expect(result.suppressedChannels).toContain('telegram');
  expect(send).not.toHaveBeenCalled();
  expect(slots.size).toBe(0);
});

it('keeps a reply without a message ID uncertain even with recovery off', async () => {
  const { db, slots } = setup();
  vi.stubEnv('DELIVERY_RECOVERY', 'off');
  send.mockResolvedValueOnce(Response.json({ ok: true }));
  const result = await dispatchNotificationEvent(db, event);
  expect(result.deliveredChannels).not.toContain('telegram');
  expect(slots.size).toBe(1);
  await sweepNotifications(db, NOW);
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not fall back to plain text after an unlink during the formatted request', async () => {
  const { db, tables } = setup();
  send.mockImplementationOnce(async () => {
    tables.telegram_chat_proofs.length = 0;
    return Response.json({ ok: false, description: "Bad Request: can't parse entities" }, { status: 400 });
  });
  await dispatchNotificationEvent(db, event);
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not retry a refusal when the service-only authorization is missing', async () => {
  const { db, tables } = setup();
  send.mockResolvedValueOnce(refused());
  await dispatchNotificationEvent(db, event);
  tables.read_claims.length = 0;
  await sweepNotifications(db, NOW);
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not use a confirmed refusal after the stored briefing text changes', async () => {
  const { db, tables } = setup();
  send.mockResolvedValueOnce(refused());
  await dispatchNotificationEvent(db, event);
  tables.notification_events[0].body = 'A different briefing';
  await sweepNotifications(db, NOW);
  expect(send).toHaveBeenCalledTimes(1);
});

const guide = {
  ...event, type: 'daily_digest' as const, title: 'Morning guide',
  payload: { slot: 'morning', opens_at: '2026-12-23T21:00:00Z' },
  dedupeKey: 'reader_guide:morning:u1:2026-12-24',
};

it('a reader guide competes with the morning edition for the same Sydney date and destination', async () => {
  vi.setSystemTime(new Date('2026-12-23T21:35:00Z'));
  const { db } = setup(undefined, 'morning');
  expect(await destinationSlots(db).reserve(CHAT, DAY, 'morning')).not.toBeNull();
  expect((await dispatchNotificationEvent(db, guide)).suppressedChannels).toContain('telegram');
  expect(send).not.toHaveBeenCalled();
});

it('a nightly weekly replacement competes with the reader guide for the morning slot', async () => {
  vi.setSystemTime(new Date('2026-12-23T21:35:00Z'));
  const { db } = setup(undefined, 'morning');
  const weekly = { ...guide, type: 'weekly_report' as const, dedupeKey: 'weekly_report:u1:2026-12-24' };
  await Promise.all([dispatchNotificationEvent(db, weekly), dispatchNotificationEvent(db, guide)]);
  expect(send).toHaveBeenCalledTimes(1);
});

it('does not dispatch a late guide even with a newly created event', async () => {
  vi.setSystemTime(new Date('2026-12-24T00:01:00Z'));
  const { db } = setup(undefined, 'morning');
  expect((await dispatchNotificationEvent(db, guide)).suppressedChannels).toContain('telegram');
  expect(db.rpc).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('a retry cannot extend the guide window past the worker opening time', async () => {
  vi.setSystemTime(new Date('2026-12-23T23:59:00Z'));
  const { db } = setup(undefined, 'morning');
  send.mockResolvedValueOnce(refused());
  await dispatchNotificationEvent(db, guide);
  expect(send).toHaveBeenCalledTimes(1);
  const later = new Date('2026-12-24T00:01:00Z');
  vi.setSystemTime(later);
  await sweepNotifications(db, later);
  expect(send).toHaveBeenCalledTimes(1);
});

it('the generic digest path refuses to send without a worker slot', async () => {
  const { db } = setup();
  const result = await dispatchNotificationEvent(db, { ...event, type: 'daily_digest', payload: {} });
  expect(result.suppressedChannels).toContain('telegram');
  expect(db.rpc).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
