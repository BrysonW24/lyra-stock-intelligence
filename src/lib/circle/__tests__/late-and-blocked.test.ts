// A read hours past its time stays unsent, and pausing someone who blocked the bot never undoes a newer change.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeliveryRecord } from '@/lib/notifications/types';
import type { WorldSnapshot } from '@/lib/world/compute';
import { sendCircleRead, type BroadcastIo } from '../broadcast';
import { CircleStore, type CircleMember } from '../store';
import { fakeRedis } from './fake-redis';

vi.mock('../reads', async (original) => ({
  ...(await original<typeof import('../reads')>()),
  composeRead: async () => ({ readId: 'm20261230', note: null }),
  personalise: () => 'the read',
  noteInputs: () => ({}),
}));

const at = (clock: string) => Date.parse(`2026-12-30T${clock}:00+11:00`);
const person: CircleMember = { chatId: '1001', name: 'Fixture', role: 'member', joinedAt: '2026-11-01T00:00:00Z', topics: [], holdings: [], paused: false, reads: { morning: true, evening: true } };

beforeEach(() => {
  vi.stubEnv('CHECK_IN_ENABLED', '');
  vi.stubEnv('CIRCLE_STORE', '');
  vi.stubGlobal('fetch', async () => { throw new Error('nothing here may reach the network'); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function friends(send: (store: CircleStore) => Promise<DeliveryRecord>) {
  const store = new CircleStore(fakeRedis().redis, null);
  await store.saveMember(person);
  const sends = vi.fn(() => send(store));
  const read = (nowMs: number, force = false) => sendCircleRead('morning', nowMs, {
    store,
    destinationSlots: { reserve: async () => 'kept', release: async () => {} },
    send: sends,
    snapshot: async () => ({ moves: Array.from({ length: 15 }, () => ({ symbol: 'TEST' })), missing: [] }) as unknown as WorldSnapshot,
    headlines: async () => [], ipos: async () => [], holdings: async () => [],
    circleOn: true, groupChatId: null, updatesUrl: null,
  } as unknown as BroadcastIo, { force });
  return { store, sends, read };
}
const accepted = async () => ({ status: 'sent' }) as DeliveryRecord;
const blocked = { status: 'failed', failureKind: 'refused_final', errorMessage: 'telegram sendMessage 403: Forbidden: bot was blocked by the user' } as DeliveryRecord;

describe('a scheduled read past its time', () => {
  it('is not sent more than three hours late, and says so', async () => {
    const { sends, read } = await friends(accepted);
    expect(await read(at('11:41'))).toMatchObject({ status: 'too_late', recipients: 0, lateBy: 181 });
    expect(await read(at('19:15'))).toMatchObject({ status: 'too_late' });
    expect(await read(at('07:15'), true)).toMatchObject({ status: 'too_early' });
    expect(await read(at('19:15'), true)).toMatchObject({ status: 'too_late' });
    expect(sends).not.toHaveBeenCalled();
  });

  it('is still sent at three hours, and a finished read is not called late', async () => {
    const { sends, read } = await friends(accepted);
    expect(await read(at('11:40'))).toMatchObject({ status: 'sent', delivered: 1 });
    expect((await read(at('19:15'))).status).toBe('already_sent');
    expect(sends).toHaveBeenCalledOnce();
  });
});

describe('pausing someone who blocked the bot', () => {
  it('keeps a change they made while the read was going out', async () => {
    const { store, read } = await friends(async (kept) => {
      await kept.saveMember({ ...person, holdings: ['TEST'] });
      return blocked;
    });
    expect(await read(at('08:45'))).toMatchObject({ blocked: 1 });
    expect(await store.getMember('1001')).toMatchObject({ holdings: ['TEST'], paused: true, pausedBy: 'blocked' });
  });
});
