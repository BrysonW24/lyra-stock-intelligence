import { afterEach, expect, it } from 'vitest';
import { destinationSlots } from '@/lib/circle/destination-slot';

const oldKey = process.env.CIRCLE_DESTINATION_SLOT_KEY;
afterEach(() => { if (oldKey === undefined) delete process.env.CIRCLE_DESTINATION_SLOT_KEY; else process.env.CIRCLE_DESTINATION_SLOT_KEY = oldKey; });

function fake() {
  const bySlot = new Map<string, string>();
  const byToken = new Map<string, string>();
  const rpc = async (name: string, args: Record<string, unknown>) => {
    if (name === 'reserve_circle_destination_slot') {
      const key = `${args.p_destination_hash}:${args.p_day}:${args.p_slot}`;
      if (bySlot.has(key)) return { data: null, error: null };
      const token = String(args.p_token);
      bySlot.set(key, token); byToken.set(token, key);
      return { data: token, error: null };
    }
    if (name === 'release_circle_destination_slot') {
      const token = String(args.p_token); const key = byToken.get(token);
      if (key && bySlot.get(key) === token) bySlot.delete(key);
      byToken.delete(token);
      return { data: null, error: null };
    }
    throw Error('unexpected RPC');
  };
  return { rpc, bySlot };
}

it('claims once for the same destination/day/slot and cannot release with a stale token', async () => {
  process.env.CIRCLE_DESTINATION_SLOT_KEY = 'fictional-secret-for-local-slot-tests-123';
  const store = fake(); const slots = destinationSlots(store as never);
  const first = await slots.reserve('123', '2026-12-30', 'morning');
  expect(first).toBeTruthy();
  expect(await slots.reserve('123', '2026-12-30', 'morning')).toBeNull();
  await slots.release('00000000-0000-4000-8000-000000000000');
  expect(await slots.reserve('123', '2026-12-30', 'morning')).toBeNull();
  expect(await slots.reserve('123', '2026-12-30', 'evening')).toBeTruthy();
});

it('normalizes the destination before hashing so spacing cannot acquire another copy', async () => {
  process.env.CIRCLE_DESTINATION_SLOT_KEY = 'fictional-secret-for-local-slot-tests-123';
  const slots = destinationSlots(fake() as never);
  expect(await slots.reserve('123', '2026-12-30', 'morning')).toBeTruthy();
  expect(await slots.reserve(' 123 ', '2026-12-30', 'morning')).toBeNull();
});

it('fails closed for absent storage and malformed inputs', async () => {
  process.env.CIRCLE_DESTINATION_SLOT_KEY = 'fictional-secret-for-local-slot-tests-123';
  expect(await destinationSlots(null).reserve('123', '2026-12-30', 'morning')).toBeNull();
  const slots = destinationSlots(fake() as never);
  expect(await slots.reserve(' ', '2026-12-30', 'morning')).toBeNull();
  expect(await slots.reserve('123', '2026-02-30', 'morning')).toBeNull();
});

it('allows a configured group to take its own slot without sharing a private chat claim', async () => {
  process.env.CIRCLE_DESTINATION_SLOT_KEY = 'fictional-secret-for-local-slot-tests-123';
  const slots = destinationSlots(fake() as never);
  expect(await slots.reserve('123', '2026-12-30', 'morning')).toBeTruthy();
  expect(await slots.reserve('-123', '2026-12-30', 'morning')).toBeTruthy();
  expect(await slots.reserve(' -123 ', '2026-12-30', 'morning')).toBeNull();
});
