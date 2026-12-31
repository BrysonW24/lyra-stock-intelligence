// An evening firing that starts after midnight is late for the evening before, not early for tonight.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeliveryRecord } from '@/lib/notifications/types';
import type { SupabaseLike } from '@/lib/subscribe-store';
import type { WorldSnapshot } from '@/lib/world/compute';
import { briefingFromRow } from '@/lib/briefing';
import { sendCircleRead, type BroadcastIo } from '../broadcast';
import { destinationSlots } from '../destination-slot';
import { readIdFor } from '../commands';
import { sydneyDate } from '../reads';
import { CircleStore, type CircleMember, type ReadKind } from '../store';
import { fakeRedis } from './fake-redis';

const at = (time: string) => Date.parse(`${time}:00+11:00`);
const person: CircleMember = { chatId: '1001', name: 'Fixture', role: 'member', joinedAt: '2026-11-01T00:00:00Z', topics: [], holdings: [], paused: false, reads: { morning: true, evening: true } };

beforeEach(() => {
  vi.stubEnv('CHECK_IN_ENABLED', '');
  vi.stubEnv('CIRCLE_STORE', '');
  vi.stubGlobal('fetch', async () => { throw new Error('nothing here may reach the network'); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function friends() {
  const store = new CircleStore(fakeRedis().redis, null);
  await store.saveMember(person);
  const send = vi.fn(async () => ({ status: 'sent' }) as DeliveryRecord);
  const read = (nowMs: number, kind: ReadKind = 'evening') => sendCircleRead(kind, nowMs, {
    store, send,
    destinationSlots: { reserve: async () => 'kept', release: async () => {} },
    snapshot: async () => ({ moves: [], missing: [] }) as unknown as WorldSnapshot,
    headlines: async () => [], ipos: async () => [], holdings: async () => [],
    circleOn: true, groupChatId: null, updatesUrl: null,
  } as unknown as BroadcastIo);
  return { store, send, read };
}

describe('an evening read whose run starts after midnight', () => {
  it('says too late, for the evening before, and sends nothing', async () => {
    const { send, read } = await friends();
    expect(await read(at('2026-12-31T00:30'))).toMatchObject({ status: 'too_late', lateBy: 320, readId: readIdFor('evening', '2026-12-30') });
    expect(send).not.toHaveBeenCalled();
  });

  it('says already sent when the evening before did go out', async () => {
    const { store, read } = await friends();
    await store.claimOnce(`read-done:${readIdFor('evening', '2026-12-30')}`, 86_400);
    expect((await read(at('2026-12-31T00:30'))).status).toBe('already_sent');
  });

  it('leaves the season\'s early firing and the morning read as they were', async () => {
    const { read } = await friends();
    expect((await read(at('2026-12-31T18:10'))).status).toBe('too_early');
    expect((await read(at('2026-12-31T00:30'), 'morning')).status).toBe('too_early');
  });

  it('finds the evening before on the night the clocks go forward', async () => {
    const { read } = await friends();
    const night = Date.parse('2026-10-05T00:30:00+11:00'); // Sunday 4 October had 23 hours
    expect(sydneyDate(night)).toBe('2026-10-05');
    expect(await read(night)).toMatchObject({ status: 'too_late', readId: readIdFor('evening', '2026-10-04') });
  });
});

it('hands the give-back to the server when the slot store does not answer, and nothing when it does', async () => {
  vi.useFakeTimers();
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fixture-key-of-at-least-32-characters');
  const later = vi.fn();
  let silent = true;
  const released: unknown[] = [];
  const rpc = (name: string, args: Record<string, unknown>) => {
    if (name === 'release_circle_destination_slot') { released.push(args.p_token); return Promise.resolve({ data: null, error: null }); }
    return silent ? new Promise<never>(() => {}) : Promise.resolve({ data: args.p_token, error: null });
  };
  const slots = destinationSlots({ from: () => ({}), rpc } as unknown as SupabaseLike, later);
  const asked = slots.reserve('42', '2026-12-30', 'evening');
  await vi.advanceTimersByTimeAsync(5_001);
  expect(await asked).toBeNull();
  expect(later).toHaveBeenCalledOnce();
  const work = later.mock.calls[0]![0] as Promise<unknown>;
  await vi.advanceTimersByTimeAsync(5_001);
  await work; // it always ends, even when the answer never comes
  expect(released).toHaveLength(1);
  silent = false;
  expect(await slots.reserve('42', '2026-12-30', 'evening')).toEqual(expect.any(String));
  expect(later).toHaveBeenCalledOnce();
});

it('gives an edition that was sent again the time its research finished', () => {
  const row = {
    finished_at: '2026-12-30T10:20:00Z',
    payload: { date: '2026-12-30', researched_at: '2026-12-30T09:24:00Z', items: [{ headline: 'A deal', what_happened: 'It closed.', why_it_matters: 'It adds supply.', risks: 'None given.', sources: [{ label: 'Wire', url: 'https://news.example/1' }] }] },
  };
  expect(briefingFromRow(row)?.generatedAt).toBe('2026-12-30T09:24:00Z');
});
