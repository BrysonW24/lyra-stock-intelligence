/** An alert held for later: how long it waits, what a mute does to it, and a sender that stopped halfway. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { releaseHeldEvents, retireMutedLevelRetries, sweepNotifications } from '../dispatch';
import { baseTables, eventRow, fakeSupabase, type Row } from './fake-supabase';

const NOW = new Date('2026-12-24T03:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

let sends: ReturnType<typeof vi.fn>;
// The Slack sender remembers what it sent, so each test's alert needs its own id.
let made = 0;
let id = '';
beforeEach(() => {
  id = `evt-${++made}`;
  sends = vi.fn(async () => new Response('ok', { status: 200 }));
  vi.stubGlobal('fetch', sends);
});
afterEach(() => vi.unstubAllGlobals());

function held(hours: number, event: Row = {}, delivery: Row = {}) {
  const tables = baseTables();
  tables.notification_events.push(eventRow(id, { created_at: hoursAgo(hours), ...event }));
  tables.notification_deliveries.push({
    event_id: id, user_id: 'u1', channel: 'held', status: 'held', idempotency_key: `${id}:held`, created_at: hoursAgo(hours), ...delivery,
  });
  const row = () => tables.notification_deliveries.find((one) => one.channel === 'held');
  return { tables, db: fakeSupabase(tables), row };
}

const LEVEL = { type: 'watchlist_price_move', dedupe_key: 'reader_level:NVDA:below:120.00:2026-12-23' };

it.each([
  ['a night', 14, 1, 'released'],
  ['exactly a day', 24, 1, 'released'],
  ['just over a day', 24.01, 0, 'suppressed'],
  ['three weeks', 21 * 24, 0, 'suppressed'],
])('an alert held for %s', async (_, hours, sent, status) => {
  const { db, row } = held(hours, LEVEL);
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(sent);
  expect(sends).toHaveBeenCalledTimes(sent);
  expect(row()?.status).toBe(status);
});

it('does not bring back weeks of alerts when instant alerts are switched on again', async () => {
  const { tables, db } = held(21 * 24);
  tables.user_alert_preferences[0]!.alerts_enabled = true;
  await sweepNotifications(db, NOW);
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
});

it.each([
  ['a level', LEVEL],
  ['any other alert', { dedupe_key: 'signal_alert:NVDA:2026-12-23' }],
])('a mute saved and lifted between two sweeps does not bring back %s', async (_, event) => {
  const { db, row } = held(3, event);
  expect(await retireMutedLevelRetries(db, 'u1', { muted_symbols: ['NVDA'] }, NOW)).toBe(true);
  expect(row()).toMatchObject({ status: 'suppressed', error_message: 'muted symbol' });
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(0);
  expect(sends).not.toHaveBeenCalled();
});

it('a mute seen by a sweep ends an alert that is not a level too', async () => {
  const { tables, db, row } = held(3, { dedupe_key: 'signal_alert:NVDA:2026-12-23' });
  tables.user_alert_preferences[0]!.muted_symbols = ['NVDA'];
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(0);
  expect(row()?.status).toBe('suppressed');
  tables.user_alert_preferences[0]!.muted_symbols = [];
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(0);
  expect(sends).not.toHaveBeenCalled();
});

it.each([
  ['another name muted', { muted_symbols: ['AMD'] }],
  ['nothing muted', { mute_all: false }],
])('keeps a held alert with %s', async (_, saved) => {
  const { db, row } = held(3, LEVEL);
  expect(await retireMutedLevelRetries(db, 'u1', saved, NOW)).toBe(true);
  expect(row()?.status).toBe('held');
  expect(await releaseHeldEvents(db, 'u1', NOW)).toBe(1);
  expect(sends).toHaveBeenCalledTimes(1);
});

it('leaves another reader\'s held alert alone', async () => {
  const { db, row } = held(3, { ...LEVEL, user_id: 'u2' }, { user_id: 'u2' });
  expect(await retireMutedLevelRetries(db, 'u1', { mute_all: true }, NOW)).toBe(true);
  expect(row()?.status).toBe('held');
});

it('does not send twice when a sender stopped after sending and before saying so', async () => {
  const { tables, db, row } = held(3, LEVEL, { status: 'releasing', attempted_at: hoursAgo(1) });
  tables.notification_deliveries.push({ event_id: id, user_id: 'u1', channel: 'slack', status: 'sent', idempotency_key: `${id}:slack:ch-1`, created_at: hoursAgo(1) });
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
  expect(row()?.status).toBe('released');
});

// Quiet from 10pm to 10am in Sydney. The daily full sweep runs at 9:05am there in summer, inside those hours.
it.each([
  ['the 9:05am sweep that day, still quiet', '2026-12-24T09:05:00+11:00', 0, 'held'],
  ['an hour after quiet hours end', '2026-12-24T11:00:00+11:00', 1, 'released'],
  ['the 9:05am sweep a day later, over 24 hours old and quiet again', '2026-12-25T09:05:00+11:00', 0, 'held'],
  ['a day after quiet hours ended', '2026-12-25T10:00:00+11:00', 1, 'released'],
  ['more than a day after they ended', '2026-12-25T10:01:00+11:00', 0, 'suppressed'],
])('an alert made at 6am in quiet hours that end at 10am: %s', async (_, at, sent, status) => {
  const { tables, db, row } = held(0, { ...LEVEL, created_at: '2026-12-24T06:00:00+11:00' });
  Object.assign(tables.user_alert_preferences[0]!, { quiet_hours_enabled: true, quiet_start: '22:00', quiet_end: '10:00', timezone: 'Australia/Sydney' });
  await sweepNotifications(db, new Date(at));
  expect(sends).toHaveBeenCalledTimes(sent);
  expect(row()?.status).toBe(status);
});

it('switching instant alerts on again does not bring back weeks of alerts made overnight', async () => {
  const { tables, db, row } = held(0, { ...LEVEL, created_at: '2026-12-03T02:00:00+11:00' });
  Object.assign(tables.user_alert_preferences[0]!, { alerts_enabled: true, quiet_hours_enabled: true, quiet_start: '22:00', quiet_end: '07:00', timezone: 'Australia/Sydney' });
  await sweepNotifications(db, NOW);
  expect(sends).not.toHaveBeenCalled();
  expect(row()?.status).toBe('suppressed');
});
