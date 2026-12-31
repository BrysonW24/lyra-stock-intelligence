/** A sender that stops partway: an alert it never began still goes, and one it may have sent never goes twice. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toMessages, type DeliveryRow, type EventRow } from '@/lib/messaging/centre';
import { dispatchNotificationEvent, releaseHeldEvents, sweepNotifications } from '../dispatch';
import { baseTables, eventRow, fakeSupabase, type Row } from './fake-supabase';

const NOW = new Date('2026-12-24T03:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const ALERT = { userId: 'u1', type: 'signal_alert' as const, title: 'NVDA signal', body: 'NVDA entered the reset band.', symbol: 'NVDA', dedupeKey: 'signal:nvda:1' };

let sends: ReturnType<typeof vi.fn>;
// The Slack sender remembers a copy it sent for as long as the process lives, which would hide a repeat.
let count = 0;
let id = '';
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  sends = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', sends);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function made(minutes: number, event: Row = {}) {
  const tables = baseTables();
  id = `stops-${(count += 1)}`;
  tables.notification_events.push(eventRow(id, { created_at: minutesAgo(minutes), ...event }));
  return { tables, db: fakeSupabase(tables) };
}

/** The same database, but adding a row to the send record fails while `broken()` says so. */
function failing(tables: Record<string, Row[]>, broken: (row: Row) => boolean) {
  const db = fakeSupabase(tables);
  return {
    from: (table: string) => {
      const query = db.from(table);
      if (table !== 'notification_deliveries') return query;
      const insert = query.insert.bind(query);
      query.insert = ((row: Row) => (broken(row) ? Promise.resolve({ data: null, error: { code: '08006', message: 'connection failure' } }) : insert(row))) as never;
      return query;
    },
  };
}

it('an alert whose sender stopped before it began goes once, at the next sweep', async () => {
  const { tables, db } = made(20);
  expect((await sweepNotifications(db, NOW)).released).toBe(1);
  await sweepNotifications(db, NOW);
  expect(sends).toHaveBeenCalledTimes(1);
  expect(tables.notification_deliveries.map((row) => [row.channel, row.status])).toEqual([['held', 'released'], ['slack', 'sent']]);
});

it('it also goes with that reader\'s next alert, and two passes at once send it once', async () => {
  const { db } = made(20);
  await dispatchNotificationEvent(db, { ...ALERT, now: NOW });
  expect(sends).toHaveBeenCalledTimes(2);

  const second = made(20);
  await Promise.all([sweepNotifications(second.db, NOW), sweepNotifications(second.db, NOW)]);
  expect(sends).toHaveBeenCalledTimes(3);
});

it.each([
  ['made a moment ago, so its sender may still be at work', 5, {}],
  ['more than a day old', 25 * 60, {}],
  ['a scheduled summary, which has its own claim', 20, { type: 'daily_digest' }],
  ['a personal read, which has its own claim', 20, { type: 'market_read' }],
])('leaves alone one that is %s', async (_, minutes, event) => {
  const { tables, db } = made(minutes, event);
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
  expect(tables.notification_deliveries).toHaveLength(0);
});

it('leaves alone one the router decided not to send', async () => {
  const { tables, db } = made(20);
  tables.notification_deliveries.push({ event_id: id, user_id: 'u1', channel: 'router', status: 'suppressed', idempotency_key: `${id}:router`, created_at: minutesAgo(20) });
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
});

it('the send is on record as not known while it is going out, and as sent once it is answered', async () => {
  const tables = baseTables();
  const during: Row[] = [];
  sends.mockImplementation(async () => {
    during.push(...tables.notification_deliveries.map((row) => ({ ...row })));
    return new Response('ok', { status: 200 });
  });
  await dispatchNotificationEvent(fakeSupabase(tables), { ...ALERT, now: NOW });
  expect(during).toMatchObject([{ channel: 'slack', status: 'failed', error_message: null, destination: null }]);
  expect(tables.notification_deliveries).toMatchObject([{ channel: 'slack', status: 'sent' }]);
  expect(JSON.stringify(tables.notification_deliveries)).not.toContain('secretsecretsecret');
});

it('a held alert whose sender stopped mid-send is never sent again, and Messages says it may not have arrived', async () => {
  const { tables, db } = made(60);
  tables.notification_deliveries.push(
    { event_id: id, user_id: 'u1', channel: 'held', status: 'releasing', attempted_at: minutesAgo(30), idempotency_key: `${id}:held`, created_at: minutesAgo(60) },
    { event_id: id, user_id: 'u1', channel: 'slack', status: 'failed', error_message: null, idempotency_key: `${id}:slack:ch-1`, created_at: minutesAgo(30) },
  );
  await sweepNotifications(db, NOW);
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
  const [message] = toMessages(tables.notification_events as unknown as EventRow[], tables.notification_deliveries as unknown as DeliveryRow[], new Set(), NOW.getTime());
  expect(message).toMatchObject({ outcome: 'unconfirmed', doubt: 'no_reason' });
});

it('nothing goes out while the record cannot be written, and the alert goes once when it can', async () => {
  const tables = baseTables();
  let down = true;
  const db = failing(tables, () => down);
  expect(await dispatchNotificationEvent(db, { ...ALERT, now: NOW })).toMatchObject({ ok: false, deliveredChannels: [] });
  expect(sends).not.toHaveBeenCalled();

  down = false;
  const later = new Date(NOW.getTime() + 20 * 60_000);
  await sweepNotifications(db, later);
  await sweepNotifications(db, later);
  expect(sends).toHaveBeenCalledTimes(1);
});

it('a held alert goes back to waiting when its send cannot be recorded', async () => {
  const { tables } = made(60);
  tables.notification_deliveries.push({ event_id: id, user_id: 'u1', channel: 'held', status: 'held', idempotency_key: `${id}:held`, created_at: minutesAgo(60) });
  let down = true;
  const db = failing(tables, (row) => down && row.channel === 'slack');
  await expect(releaseHeldEvents(db, 'u1', NOW)).rejects.toThrow('not sent');
  expect(sends).not.toHaveBeenCalled();
  expect(tables.notification_deliveries[0]!.status).toBe('held');
  down = false;
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(1);
  expect(sends).toHaveBeenCalledTimes(1);
});
