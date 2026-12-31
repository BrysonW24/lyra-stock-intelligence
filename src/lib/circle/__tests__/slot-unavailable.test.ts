// A slot nobody could reserve is not a slot somebody else has: the first is a fault, the second is the rule working.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeliveryRecord } from '@/lib/notifications/types';
import type { SupabaseLike } from '@/lib/subscribe-store';
import type { WorldSnapshot } from '@/lib/world/compute';
import { sendCircleRead, type BroadcastIo } from '../broadcast';
import { destinationSlots } from '../destination-slot';
import { CircleStore } from '../store';
import { fakeRedis } from './fake-redis';

vi.mock('../reads', async (original) => ({
  ...(await original<typeof import('../reads')>()),
  composeRead: async () => ({ readId: 'm20261230', note: null }),
  personalise: () => 'the read',
  noteInputs: () => ({}),
}));

const KEY = 'fictional-key-for-slot-tests-0123456789';
const FIRST = Date.parse('2026-12-30T08:45:00+11:00');
const LATER = Date.parse('2026-12-30T09:15:00+11:00');
type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const client = (rpc?: Rpc) => ({ from: () => ({}), rpc }) as unknown as SupabaseLike;
const grants: Rpc = async (_, args) => ({ data: args.p_token, error: null });
const taken: Rpc = async () => ({ data: null, error: null });
const noFunction: Rpc = async () => ({ data: null, error: { code: 'PGRST202' } });

beforeEach(() => {
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', KEY);
  vi.stubEnv('CHECK_IN_ENABLED', '');
  vi.stubEnv('CIRCLE_STORE', '');
  vi.stubGlobal('fetch', async () => { throw new Error('nothing here may reach the network'); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('what the reservation says', () => {
  const ask = async (rpc?: Rpc) => {
    const unavailable = vi.fn();
    const token = await destinationSlots(client(rpc)).reserve('42', '2026-12-30', 'morning', unavailable);
    return { token, unavailable: unavailable.mock.calls.length };
  };

  it('keeps apart a slot that is ours, one that is taken, and no answer', async () => {
    expect(await ask(grants)).toEqual({ token: expect.any(String), unavailable: 0 });
    expect(await ask(taken)).toEqual({ token: null, unavailable: 0 });
    expect(await ask(async () => ({ data: null, error: { code: '23505' } }))).toEqual({ token: null, unavailable: 0 });
    expect(await ask(noFunction)).toEqual({ token: null, unavailable: 1 });
    expect(await ask(async () => { throw new Error('away'); })).toEqual({ token: null, unavailable: 1 });
    expect(await ask(undefined)).toEqual({ token: null, unavailable: 1 });
  });

  it('is unavailable without its key', async () => {
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', '');
    expect(await ask(grants)).toEqual({ token: null, unavailable: 1 });
  });
});

describe('a slot the database kept but whose answer was lost', () => {
  /** A database that keeps its row, and loses the first answer in the way given. */
  function database(lose: (answer: { data: unknown; error: unknown }) => Promise<{ data: unknown; error: unknown }>) {
    let holder: unknown = null;
    let lost = false;
    const rpc: Rpc = async (name, args) => {
      if (name === 'release_circle_destination_slot') {
        if (holder === args.p_token) holder = null;
        return { data: null, error: null };
      }
      const answer = { data: holder ? null : args.p_token, error: null };
      holder ??= args.p_token;
      if (lost) return answer;
      lost = true;
      return lose(answer);
    };
    return { rpc };
  }
  const again = async (rpc: Rpc) => {
    const unavailable = vi.fn();
    const slots = destinationSlots(client(rpc));
    expect(await slots.reserve('42', '2026-12-30', 'morning', unavailable)).toBeNull();
    expect(unavailable).toHaveBeenCalledOnce();
    return slots.reserve('42', '2026-12-30', 'morning');
  };

  it.each([
    ['the connection drops', async () => { throw new Error('away'); }],
    ['the client reports a failed fetch', async () => ({ data: null, error: { message: 'fetch failed', code: '' } })],
  ])('is free for the next try when %s', async (_, lose) => {
    expect(await again(database(lose).rpc)).toEqual(expect.any(String));
  });

  it('is given back when the answer comes after the wait has ended', async () => {
    vi.useFakeTimers();
    try {
      let holder: unknown = null;
      const rpc: Rpc = async (name, args) => {
        if (name === 'release_circle_destination_slot') {
          if (holder === args.p_token) holder = null;
          return { data: null, error: null };
        }
        // Kept only after the first give-back has already found nothing to remove.
        await new Promise((resolve) => setTimeout(resolve, 8_000));
        holder = args.p_token;
        return { data: args.p_token, error: null };
      };
      const first = destinationSlots(client(rpc)).reserve('42', '2026-12-30', 'morning');
      await vi.advanceTimersByTimeAsync(5_001);
      expect(await first).toBeNull();
      await vi.advanceTimersByTimeAsync(4_000);
      expect(holder).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('never frees a slot another sender holds', async () => {
    const calls: string[] = [];
    await destinationSlots(client(async (name) => { calls.push(name); return { data: null, error: null }; })).reserve('42', '2026-12-30', 'morning');
    expect(calls).toEqual(['reserve_circle_destination_slot']);
  });
});

describe('the friends read when no slot can be reserved', () => {
  async function friends() {
    const store = new CircleStore(fakeRedis().redis, null);
    for (const chatId of ['1001', '1002']) {
      await store.saveMember({ chatId, name: 'Fixture', role: 'member', joinedAt: '2026-11-01T00:00:00Z', topics: [], holdings: [], paused: false, reads: { morning: true, evening: true } });
    }
    const sent: string[] = [];
    const read = (at: number, rpc: Rpc | null) => sendCircleRead('morning', at, {
      store,
      destinationSlots: rpc ? destinationSlots(client(rpc)) : undefined,
      send: async (chatId: string) => { sent.push(chatId); return { status: 'sent' } as DeliveryRecord; },
      snapshot: async () => ({ moves: Array.from({ length: 15 }, () => ({ symbol: 'TEST' })), missing: [] }) as unknown as WorldSnapshot,
      headlines: async () => [], ipos: async () => [], holdings: async () => [],
      circleOn: true, groupChatId: null, updatesUrl: null,
    } as unknown as BroadcastIo);
    return { read, sent };
  }

  it.each([['the function is missing', noFunction], ['nothing was wired in', null]] as const)('says not sent when %s, and the next firing sends', async (_, rpc) => {
    const { read, sent } = await friends();
    expect(await read(FIRST, rpc)).toMatchObject({ status: 'not_sent', recipients: 2, delivered: 0, skipped: 2, unreserved: 2 });
    expect(sent).toEqual([]);
    expect(await read(LATER, grants)).toMatchObject({ status: 'sent', delivered: 2 });
    expect(sent).toEqual(['1001', '1002']);
    expect((await read(LATER, grants)).status).toBe('already_sent');
  });

  it('is quiet when another sender has the slot', async () => {
    const { read, sent } = await friends();
    const result = await read(FIRST, taken);
    expect(result).toMatchObject({ status: 'sent', delivered: 0, skipped: 2 });
    expect(result).not.toHaveProperty('unreserved');
    expect(sent).toEqual([]);
  });
});
