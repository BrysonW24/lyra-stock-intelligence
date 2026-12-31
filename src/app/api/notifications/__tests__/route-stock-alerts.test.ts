/**
 * The Stock alerts switch, as the server keeps it. Off is briefs only, on is ordinary alerts. The server decides who may
 * turn it off, a refusal saves nothing at all, and turning it on changes only an account that is on briefs only.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: { id: 'u1' } as Record<string, unknown>,
  row: null as Record<string, unknown> | null,
  readError: null as { message: string } | null,
  /** What the server key finds among the other accounts. Null: there is no server key. */
  others: { data: [] as Array<{ user_id: string }> | null, error: null as { message: string } | null } as { data: Array<{ user_id: string }> | null; error: { message: string } | null } | null,
  writes: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/supabase/server', () => {
  const reader = (table: string) => {
    const answer = () => (table === 'user_alert_preferences' ? { data: db.row, error: db.readError } : { data: table === 'profiles' ? null : [], count: 0, error: null });
    const node: Record<string, unknown> = {
      maybeSingle: async () => answer(),
      then: (resolve: (value: unknown) => unknown) => resolve(answer()),
      upsert: async (row: Record<string, unknown>) => (db.writes.push(row), { error: null }),
    };
    for (const step of ['select', 'eq', 'in', 'gte', 'order', 'range']) node[step] = () => node;
    return node;
  };
  const server = () => {
    const node: Record<string, unknown> = { limit: async () => db.others };
    for (const step of ['select', 'eq', 'neq']) node[step] = () => node;
    return node;
  };
  return {
    createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user } }) }, from: reader }),
    createSupabaseServiceClient: () => (db.others ? { from: server } : null),
  };
});
vi.mock('@/lib/notifications/chat-proof', () => ({
  withProvenTelegram: async (_server: unknown, _user: string, rows: unknown[]) => rows,
  chatProofAvailable: async () => true,
}));

import { GET, PATCH } from '../route';

const OWNER = { id: 'u1', email: 'owner@example.test', email_confirmed_at: '2026-01-05T00:00:00Z' };
const save = (preferences: Record<string, unknown>) =>
  PATCH(new NextRequest('http://localhost/api/notifications', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preferences }) }));
const read = async () => (await (await GET()).json()) as Record<string, unknown>;

beforeEach(() => {
  vi.stubEnv('FOUNDER_EMAILS', 'owner@example.test');
  db.user = OWNER;
  db.row = { frequency: 'hourly', alert_mode: 'live' };
  db.readError = null;
  db.others = { data: [], error: null };
  db.writes.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

/** Every account the server does not let turn Stock alerts off. */
const REFUSED: Array<[string, () => void]> = [
  ['any other reader', () => { db.user = { ...OWNER, email: 'reader@example.test' }; }],
  ['an address nobody confirmed', () => { db.user = { ...OWNER, email_confirmed_at: null }; }],
  ['a server with no owner list', () => { vi.stubEnv('FOUNDER_EMAILS', ''); }],
  ['a server with no key of its own', () => { db.others = null; }],
  ['the sender already serving another account', () => { db.others = { data: [{ user_id: 'u2' }], error: null }; }],
  ['a check that failed', () => { db.others = { data: null, error: { message: 'boom' } }; }],
];

describe('turning Stock alerts off', () => {
  it('saves briefs only on Sydney time, whatever time zone was sent, with the rest of the form', async () => {
    const answer = await save({ stockAlerts: false, timezone: 'America/New_York', levelAlerts: false });
    expect(answer.status).toBe(200);
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0]).toMatchObject({ user_id: 'u1', frequency: 'briefings_only', timezone: 'Australia/Sydney', level_alerts: false });
  });

  it.each(REFUSED)('is refused for %s, and nothing sent with it is saved', async (_who, set) => {
    set();
    const answer = await save({ stockAlerts: false, levelAlerts: false });
    expect(answer.status).toBe(403);
    expect(await answer.json()).toEqual({ ok: false, error: 'Briefs only cannot be chosen on this account yet.' });
    expect(db.writes).toEqual([]);
  });

  it('stays off for an account already on briefs only', async () => {
    db.user = { ...OWNER, email: 'reader@example.test' };
    db.row = { frequency: 'briefings_only' };
    expect((await save({ stockAlerts: false })).status).toBe(200);
    expect(db.writes[0]).toMatchObject({ frequency: 'briefings_only', timezone: 'Australia/Sydney' });
  });
});

describe('turning Stock alerts on', () => {
  it.each([['an owner', OWNER], ['any reader', { ...OWNER, email: 'reader@example.test' }]])('ends briefs only for %s, as a choice setup never writes over', async (_who, user) => {
    db.user = user;
    db.row = { frequency: 'briefings_only', timezone: 'Australia/Sydney' };
    expect((await save({ stockAlerts: true, timezone: 'Australia/Perth' })).status).toBe(200);
    expect(db.writes[0]).toMatchObject({ frequency: 'daily', timezone: 'Australia/Perth' });
    // Only what was asked: no mode, no mute and no alert switch is turned on with it.
    for (const key of ['alert_mode', 'mute_all', 'alerts_enabled', 'level_alerts']) expect(db.writes[0], key).not.toHaveProperty(key);
  });

  it('leaves an account that is not on briefs only as it is', async () => {
    await save({ stockAlerts: true });
    expect(db.writes[0]).not.toHaveProperty('frequency');
  });
});

describe('what is never read as a choice', () => {
  it.each([undefined, null, 'false', 0, ''])('a stockAlerts of %j', async (stockAlerts) => {
    db.row = { frequency: 'briefings_only' };
    expect((await save({ stockAlerts, levelAlerts: true })).status).toBe(200);
    expect(db.writes[0]).toMatchObject({ level_alerts: true });
    expect(db.writes[0]).not.toHaveProperty('frequency');
  });

  it.each([true, false])('%s, when the saved row could not be read: it is said and nothing is saved', async (stockAlerts) => {
    db.readError = { message: 'boom' };
    const answer = await save({ stockAlerts });
    expect(answer.status).toBe(503);
    expect(db.writes).toEqual([]);
  });
});

describe('the time zone a device sends with another save', () => {
  it.each([
    ['is left out for an account on briefs only', 'briefings_only', 'America/New_York', undefined],
    ['is kept when it is the one the briefs run on', 'briefings_only', 'Australia/Sydney', 'Australia/Sydney'],
    ['is saved for every other account', 'hourly', 'America/New_York', 'America/New_York'],
  ])('%s', async (_what, frequency, timezone, kept) => {
    db.row = { frequency };
    expect((await save({ muteAll: true, timezone })).status).toBe(200);
    expect(db.writes[0]).toMatchObject({ mute_all: true });
    expect(db.writes[0].timezone).toBe(kept);
    expect(db.writes[0]).not.toHaveProperty('frequency');
  });

  it('is left out when the saved row could not be read, and the mute is saved all the same', async () => {
    db.readError = { message: 'boom' };
    expect((await save({ muteAll: true, timezone: 'America/New_York' })).status).toBe(200);
    expect(db.writes[0]).toMatchObject({ mute_all: true });
    expect(db.writes[0]).not.toHaveProperty('timezone');
  });
});

describe('whether the page offers it', () => {
  it('says so for an account the sender can serve', async () => {
    expect(await read()).toMatchObject({ ok: true, stockAlertsChoice: true });
  });

  it.each(REFUSED)('says nothing of it for %s', async (_who, set) => {
    set();
    const answer = await read();
    expect(answer.ok).toBe(true);
    expect(answer).not.toHaveProperty('stockAlertsChoice');
    expect(answer).not.toHaveProperty('briefingsOnly');
  });
});
