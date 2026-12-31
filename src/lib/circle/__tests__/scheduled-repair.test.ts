// Scheduled paths only. Use the same destination ledger across all owners and senders.
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { fakeSupabase, type Row } from '@/lib/notifications/__tests__/fake-supabase';
import type { DeliveryRecord } from '@/lib/notifications/types';
import type { WorldSnapshot } from '@/lib/world/compute';
import { sendAccountReads, type AccountReadsIo } from '../account-reads';
import { holdWithMemory } from '../account-hold';
import { sendCircleRead } from '../broadcast';
import { destinationSlots as realDestinationSlots, type DestinationSlots } from '../destination-slot';
import { sendEdition, sydneyReadForChat } from '../send-edition';
import { CircleStore } from '../store';
import { fakeRedis } from './fake-redis';

// Only fixtures for content and source reads. Keep all three senders, claims and consent checks.
let parts = ['first'];
vi.mock('../morning-note', () => ({
  NOTE_CHARS: 3600,
  composeMorning: () => ({ label: 'Example', messages: parts, keys: parts.map(p => [p]) }),
}));
vi.mock('../fund-source', () => ({ morningFunds: async () => [] }));
vi.mock('../read-sources', () => ({
  rows: async (q: PromiseLike<{ data: unknown[] | null; error: unknown }>) => {
    const { data, error } = await q;
    if (error || !Array.isArray(data)) throw Error('unreadable');
    return data;
  },
  marketInputs: async () => ({}), closingScan: async () => ({ scans: [], prior: [] }),
  companyInputs: async () => ({}), ownNames: async () => ({ watched: [], holdings: [] }),
}));
vi.mock('../reads', () => ({
  sydneyDate: (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' }),
  poolNoteWriter: {}, ownNoteWriter: {}, hasOwnNote: () => false, noteInputs: () => ({}),
  composeRead: async () => ({ readId: 'm20261230', note: null }),
  namesBlocks: () => '', personalise: () => 'other',
}));
vi.mock('../personal-budget', () => ({ budgetedWriter: () => null }));

const chat = '41';
const day = '2026-12-30'; // Wednesday, Sydney UTC+11
const at = (minutes: number) => Date.parse(day + 'T08:00:00+11:00') + minutes * 60000;
const slotKey = (id: string, date: string, slot: string) => [id.trim(), date, slot].join('/');
const target = slotKey(chat, day, 'morning');
const senders = ['edition', 'circle', 'account'] as const;
type Sender = typeof senders[number];
type Outcome = 'accepted' | 'unknown' | 'timeout' | 'partial';

// Synchronous compare-and-insert before the first await, with a fresh opaque token per acquisition.
function ledger() {
  const held = new Map<string, string>();
  const requests: string[] = [];
  const releases: string[] = [];
  const destinationSlots: DestinationSlots = {
    async reserve(id, date, slot) {
      const key = slotKey(id, date, slot);
      requests.push(key);
      if (!/^[1-9]\d*$/.test(id.trim()) || !['morning', 'noon', 'evening'].includes(slot) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) || held.has(key)) return null;
      const ms = Date.parse(date + 'T00:00:00Z');
      if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return null;
      const token = randomUUID();
      held.set(key, token);
      return token;
    },
    async release(token) {
      releases.push(token);
      for (const [key, active] of held) if (active === token) held.delete(key);
    },
  };
  return { destinationSlots, held, requests, releases };
}

beforeEach(() => {
  parts = ['first'];
  vi.useFakeTimers({ toFake: ['Date'], now: at(0) });
  vi.stubEnv('DELIVERY_RECOVERY', 'on');
  vi.stubEnv('ACCOUNT_READS_ENABLED', '1');
  vi.stubEnv('CHECK_IN_ENABLED', '');
  vi.stubEnv('CIRCLE_STORE', '');
  vi.stubGlobal('fetch', async () => { throw Error('network disabled'); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('only the exact current token can release a destination, day and edition', async () => {
  const { destinationSlots: slots } = ledger();
  const acquire = () => slots.reserve(chat, day, 'morning');
  const [old, competing] = await Promise.all([acquire(), acquire()]);
  assert.ok(old);
  assert.equal(competing, null);
  await slots.release(old);
  const fresh = await acquire();
  assert.ok(fresh && fresh !== old);
  await slots.release(old);
  assert.equal(await slots.reserve(' 41 ', day, 'morning'), null);
  assert.equal(await slots.reserve('041', day, 'morning'), null);
  assert.ok(await slots.reserve('42', day, 'morning'));
  assert.ok(await slots.reserve(chat, day, 'evening'));
  assert.ok(await slots.reserve(chat, '2026-12-31', 'morning'));
  await slots.release(fresh);
  assert.ok(await acquire());
});

async function setup(next: Sender, outcome: Outcome = 'accepted', real = false) {
  const book = ledger();
  const { held, requests, releases } = book;
  let { destinationSlots } = book;
  const pref = { frequency: 'briefings_only', timezone: 'Australia/Sydney', user_id: 'A',
    mute_all: false, telegram_enabled: true, quiet_hours_enabled: false, alert_mode: 'custom' };
  const channel = { user_id: 'A', channel_type: 'telegram', destination: chat, is_active: true, is_verified: true };
  const tables: Record<string, Row[]> = {
    user_alert_preferences: [pref, { ...pref, user_id: 'B', frequency: 'hourly' }],
    notification_channels: [channel],
    telegram_chat_proofs: [{ user_id: 'A', chat_id: chat, proven_at: new Date(at(-5)).toISOString() }],
    preference_profiles: ['A', 'B'].map(user_id => ({ user_id, profile: {
      marketReads: { on: true, toldAt: new Date(at(-5)).toISOString() },
      schedule: { morning: '09:00', timezone: 'Australia/Sydney', morningDays: [3] },
    } })),
    notification_events: [], notification_deliveries: [], portfolio_positions: [], watchlist_items: [],
  };
  const client = fakeSupabase(tables) as unknown as AccountReadsIo['client'];
  if (real) {
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fictional-private-key-for-unit-tests-12345');
    const rpc = async (name: string, args: Record<string, unknown>) => {
      if (name === 'reserve_circle_destination_slot') {
        const key = target;
        requests.push(key);
        if (held.has(key)) return { data: null, error: null };
        const token = String(args.p_token);
        held.set(key, token);
        return { data: token, error: null };
      }
      assert.equal(name, 'release_circle_destination_slot');
      const token = String(args.p_token);
      releases.push(token);
      if (held.get(target) === token) held.delete(target);
      return { data: null, error: null };
    };
    (client as unknown as { rpc: typeof rpc }).rpc = rpc;
    destinationSlots = realDestinationSlots(client as never);
  }

  const store = new CircleStore(fakeRedis().redis, null);
  if (next === 'circle') await store.saveMember({ chatId: chat, name: 'Fixture', role: 'member',
    joinedAt: new Date(at(-5)).toISOString(), paused: false, reads: { morning: true, evening: false },
    topics: [], holdings: [] });
  const calls: Array<{ sender: Sender; id: string; token?: string; body: string }> = [];
  let owner = 'A';
  const sink = (sender: Sender) => async (id: string, body: string, key: string): Promise<DeliveryRecord> => {
    calls.push({ sender, id, body, token: held.get(target) });
    const record = { id: key, eventId: key, userId: owner,
      channel: 'telegram' as const, destination: id, attempt: 1, createdAt: new Date().toISOString() };
    if (calls.length === 1 && outcome === 'timeout') throw Error('synthetic timeout');
    if (calls.length === 1 && outcome === 'unknown') return { ...record, status: 'failed', failureKind: 'unknown' };
    if (calls.length === 2 && outcome === 'partial') return { ...record, status: 'failed', failureKind: 'refused_retry' };
    return { ...record, status: 'sent', providerMessageId: String(100 + calls.length) };
  };
  const empty = async () => [];
  const snapshot = async () => ({ moves: Array.from({ length: 15 }, () => ({ symbol: 'TEST' })),
    missing: [] } as unknown as WorldSnapshot);
  const shared = { store, claims: store, destinationSlots, clock: Date.now, snapshot, holdings: empty,
    headlines: empty, ipos: empty, updatesUrl: null };
  const edition = () => sendEdition({ client, destinationSlots, now: Date.now, app: 'https://fixture.invalid',
    world: snapshot, filings: empty, headlines: empty, send: sink('edition') });
  const relink = async () => {
    vi.setSystemTime(at(5));
    owner = 'B';
    channel.is_active = false;
    pref.frequency = 'hourly';
    tables.user_alert_preferences[1]!.frequency = next === 'edition' ? 'briefings_only' : 'hourly';
    tables.notification_channels.push({ ...channel, user_id: 'B', is_active: true });
    tables.telegram_chat_proofs = [{ user_id: 'B', chat_id: chat, proven_at: new Date().toISOString() }];
    parts = ['replacement'];
    vi.setSystemTime(at(next === 'edition' ? 10 : next === 'circle' ? 45 : 67));
    if (next === 'edition') return edition();
    if (next === 'account') return sendAccountReads(Date.now(), { ...shared, client, appUrl: 'https://fixture.invalid',
      send: sink('account') });
    return sendCircleRead('morning', Date.now(), { ...shared, circleOn: true, groupChatId: null,
      send: sink('circle'), held: holdWithMemory(client, store),
      sydneySlot: (id, kind, date) => sydneyReadForChat(client, id, kind, date) });
  };
  const denyRelink = async () => {
    if (next === 'edition') await assert.rejects(relink(), /^Error: check_delivery$/);
    else await relink();
  };
  return { edition, relink, denyRelink, calls, held, requests, releases, tables, destinationSlots };
}

for (const next of senders) {
  it('allows a fresh slot for the newly linked ' + next + ' reader', async () => {
    const h = await setup(next);
    await h.relink();
    assert.deepEqual(h.calls.map(c => [c.sender, c.id]), [[next, chat]]);
    assert.ok(h.calls[0]!.token && h.calls[0]!.token === h.held.get(target));
    assert.deepEqual(h.requests, [target]);
  });

  it('denies an occupied slot before transport for ' + next, async () => {
    const h = await setup(next);
    const token = await h.destinationSlots.reserve(chat, day, 'morning');
    assert.ok(token);
    await h.denyRelink();
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.requests, [target, target]);
    assert.equal(h.held.get(target), token);
    assert.deepEqual(h.releases, []);
  });

  for (const outcome of ['accepted', 'unknown', 'timeout', 'partial'] as const) {
    it('keeps ' + outcome + ' edition claimed across relink before ' + next, async () => {
      const h = await setup(next, outcome);
      if (outcome === 'partial') parts = ['first', 'second'];
      if (outcome === 'accepted') assert.equal(await h.edition(), 'sent');
      else await assert.rejects(h.edition(), /check_delivery/);
      const before = [...parts];
      const expected = outcome === 'partial' ? ['sent', 'failed'] : [outcome === 'accepted' ? 'sent' : 'failed'];
      assert.deepEqual(h.tables.notification_deliveries.map(row => row.status), expected);
      const token = h.held.get(target);
      await h.denyRelink();
      assert.deepEqual(h.calls.map(c => [c.sender, c.id, c.body]), before.map(body => ['edition', chat, body]));
      assert.ok(token && h.calls.every(c => c.token === token));
      assert.deepEqual(h.requests, [target, target]);
      assert.deepEqual(h.releases, []);
      assert.equal(h.held.get(target), token);
    });
  }
}


it('routes a relinked Circle read through the real slot adapter and shared RPC', async () => {
  const h = await setup('circle', 'accepted', true);
  await h.relink();
  assert.deepEqual(h.calls.map(c => c.sender), ['circle']);
  assert.deepEqual(h.requests, [target]);
  await h.relink();
  assert.deepEqual(h.calls.map(c => c.sender), ['circle']);
});
