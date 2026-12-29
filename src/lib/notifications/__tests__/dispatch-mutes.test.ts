/**
 * Mutes are ENFORCED on the server dispatch path. The router always had mute rules
 * (prefs.mutedSymbols / mutedThemes, rule 2) but loadPreferences never populated them - no
 * column existed - so every mute a user set (the AccountMenu "Muted" badge, timed snoozes)
 * was localStorage-only theatre: all channels kept sending. These pin migration 051's columns
 * flowing through loadPreferences into routeNotification. Each suppression test goes RED on
 * the old loader (the event delivered and fetch fired).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchNotificationEvent, releaseHeldEvents } from '../dispatch';
import { baseTables, fakeSupabase, type Row } from './fake-supabase';

function fetchMock() {
  return vi.fn(async () => new Response('ok', { status: 200 }));
}

function nvdaAlert(): Parameters<typeof dispatchNotificationEvent>[1] {
  return {
    userId: 'u1',
    type: 'signal_alert',
    title: 'NVDA signal',
    body: 'NVDA entered the reset band.',
    symbol: 'NVDA',
    relevanceScore: 90,
  };
}

describe('dispatch enforces user mutes (server-side, all channels)', () => {
  let fetchSpy: ReturnType<typeof fetchMock>;
  beforeEach(() => {
    fetchSpy = fetchMock();
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function prefsRow(overrides: Row): Row {
    return { user_id: 'u1', quiet_hours_enabled: false, slack_enabled: true, min_signal_score: 40, alert_mode: 'live', ...overrides };
  }

  it('a muted symbol suppresses the alert - nothing reaches any channel', async () => {
    const tables = baseTables();
    tables.user_alert_preferences = [prefsRow({ muted_symbols: ['NVDA'] })];

    const result = await dispatchNotificationEvent(fakeSupabase(tables), nvdaAlert());

    expect(result.ok).toBe(true);
    expect(result.routeReason).toBe('muted symbol');
    expect(result.deliveredChannels).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled(); // the Slack webhook was never touched
  });

  it('a persisted mute survives a fresh dispatch client and suppresses a triggered reader level', async () => {
    const tables = baseTables();
    tables.user_alert_preferences = [prefsRow({ muted_symbols: ['NVDA'] })];
    const crossing = {
      ...nvdaAlert(),
      type: 'watchlist_price_move' as const,
      title: 'NVDA crossed your level',
      dedupeKey: 'reader_level:NVDA:below:120.00:2026-12-29',
      now: new Date('2026-12-29T03:05:00Z'),
    };
    // A retry hits deduplication before preference routing. A separate crossing
    // must still read the same persisted mute through a newly created client.
    const first = await dispatchNotificationEvent(fakeSupabase(tables), crossing);
    const retry = await dispatchNotificationEvent(fakeSupabase(tables), crossing);
    const fresh = await dispatchNotificationEvent(fakeSupabase(tables), {
      ...crossing,
      dedupeKey: 'reader_level:NVDA:below:120.00:2026-12-30',
      now: new Date('2026-12-30T03:05:00Z'),
    });
    expect(first.routeReason).toBe('muted symbol');
    expect(retry.deduped).toBe(true);
    expect(retry.deliveredChannels).toEqual([]);
    expect(fresh.routeReason).toBe('muted symbol');
    expect(fresh.deliveredChannels).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not release or hold individual alerts for a briefing-only account', async () => {
    const tables = baseTables();
    tables.user_alert_preferences = [prefsRow({ frequency: 'briefings_only', mute_all: false })];
    const result = await dispatchNotificationEvent(fakeSupabase(tables), nvdaAlert());
    expect(result.routeReason).toBe('muted all');
    expect(tables.notification_deliveries?.some(d => d.status === 'held')).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the global "Muted" mode (mute_all) suppresses a normal alert', async () => {
    const tables = baseTables();
    tables.user_alert_preferences = [prefsRow({ mute_all: true })];

    const result = await dispatchNotificationEvent(fakeSupabase(tables), nvdaAlert());

    expect(result.routeReason).toBe('muted all');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a timed snooze (muted_until in the future) suppresses; an expired one delivers', async () => {
    const now = new Date('2026-07-18T03:00:00Z');

    const snoozed = baseTables();
    snoozed.user_alert_preferences = [prefsRow({ muted_until: '2026-07-18T04:00:00Z' })];
    const held = await dispatchNotificationEvent(fakeSupabase(snoozed), { ...nvdaAlert(), now });
    expect(held.routeReason).toBe('muted all');
    expect(fetchSpy).not.toHaveBeenCalled();

    const expired = baseTables();
    expired.user_alert_preferences = [prefsRow({ muted_until: '2026-07-18T02:00:00Z' })];
    const sent = await dispatchNotificationEvent(fakeSupabase(expired), { ...nvdaAlert(), now });
    expect(sent.deliveredChannels).toContain('slack');
    expect(fetchSpy).toHaveBeenCalledTimes(1); // expired snooze = normal delivery
  });

  it.each([
    ['global mute', { mute_all: true }],
    ['symbol mute', { muted_symbols: ['NVDA'] }],
    ['level alerts off', { level_alerts: false }],
    ['snoozed', { muted_until: '2026-12-21T20:10:00Z' }],
  ] as const)('never revives a quiet-hours crossing after a sweep sees %s', async (_, off) => {
    const tables = baseTables();
    const row = prefsRow({ quiet_hours_enabled: true, quiet_start: '22:00', quiet_end: '07:00', timezone: 'Australia/Sydney' });
    tables.user_alert_preferences = [row];
    const crossing = {
      ...nvdaAlert(), type: 'watchlist_price_move' as const,
      dedupeKey: 'reader_level:NVDA:above:120.00:2026-12-21', now: new Date('2026-12-21T18:30:00Z'),
    };
    await dispatchNotificationEvent(fakeSupabase(tables), crossing);
    const parked = tables.notification_deliveries.find((d) => d.channel === 'held');
    expect(parked?.status).toBe('held');
    tables.user_alert_preferences = [{ ...row, ...off }];
    expect(await releaseHeldEvents(fakeSupabase(tables), 'u1', new Date('2026-12-21T20:00:00Z'))).toBe(0);
    expect(parked?.status).toBe('suppressed');
    tables.user_alert_preferences = [row];
    const now = new Date('2026-12-21T20:30:00Z');
    expect(await releaseHeldEvents(fakeSupabase(tables), 'u1', now)).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    // A fresh crossing gets its own event and must still reach the enabled channel.
    const fresh = { ...crossing, now, dedupeKey: 'reader_level:NVDA:below:120.00:2026-12-22' };
    expect((await dispatchNotificationEvent(fakeSupabase(tables), fresh)).deliveredChannels).toContain('slack');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('a global mute NEVER silences a safety-critical approval request', async () => {
    const tables = baseTables();
    tables.user_alert_preferences = [prefsRow({ mute_all: true })];

    const result = await dispatchNotificationEvent(fakeSupabase(tables), {
      userId: 'u1',
      type: 'paper_approval_required',
      title: 'NVDA paper approval required',
      body: 'BUY 10 NVDA is waiting for approval.',
      symbol: 'NVDA',
      relevanceScore: 100,
    });

    expect(result.deliveredChannels).toContain('slack');
    expect(fetchSpy).toHaveBeenCalledTimes(1); // approvals keep the only-no-channels-stop-them contract
  });
});
