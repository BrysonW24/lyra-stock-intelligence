import { afterEach, expect, it, vi } from 'vitest';
import { destinationSlots } from '../destination-slot';
import type { SupabaseLike } from '@/lib/subscribe-store';

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
const client = (rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>) => ({ from: () => ({}), rpc }) as unknown as SupabaseLike;

it('rejects aliases before a store call', async () => {
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'a'.repeat(40));
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  const slots = destinationSlots(client(rpc));
  for (const chat of ['00042', '+42', '4 2', 'name', '0']) expect(await slots.reserve(chat, '2026-12-30', 'morning')).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

it('times out a hung reservation and release, clearing both timers', async () => {
  vi.useFakeTimers();
  vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'a'.repeat(40));
  const rpc = vi.fn(() => new Promise<never>(() => {}));
  const slots = destinationSlots(client(rpc));
  const reserve = slots.reserve('42', '2026-12-30', 'morning');
  await vi.advanceTimersByTimeAsync(5_001);
  expect(await reserve).toBeNull();
  const release = slots.release('11111111-1111-4111-8111-111111111111');
  await vi.advanceTimersByTimeAsync(5_001);
  await expect(release).resolves.toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});
