// A second try may go only to the pairing the first one was for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Row } from '@/lib/notifications/__tests__/fake-supabase';
import { firstPairingCheck, pairingMark } from '../first-pairing';

const FIRST = { user: 'only', chat: '41', provenAt: '2026-11-01T00:00:00Z' };
beforeEach(() => vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', 'fictional-key-for-pairing-tests-0123456789'));
afterEach(() => vi.unstubAllEnvs());

function check(change: { proof?: Row | null; payload?: Row; user?: string; chat?: string } = {}) {
  const tables: Record<string, Row[]> = {
    notification_events: [{ id: 'event-1', user_id: 'only', payload: change.payload ?? { editionKeys: [], pairingMark: pairingMark(FIRST) } }],
    telegram_chat_proofs: change.proof === null ? [] : [{ user_id: 'only', chat_id: '41', proven_at: FIRST.provenAt, ...change.proof }],
  };
  return firstPairingCheck(fakeSupabase(tables) as unknown as Parameters<typeof firstPairingCheck>[0])('event-1', change.user ?? 'only', change.chat ?? '41');
}

describe('the pairing of a first try', () => {
  it('matches while nothing has changed, and the mark holds no chat id', async () => {
    expect(await check()).toBe(true);
    expect(pairingMark(FIRST)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['the chat was linked again', { proof: { proven_at: '2026-12-31T00:00:00Z' } }],
    ['the chat was stopped', { proof: null }],
    ['another chat is linked now', { proof: { chat_id: '43' }, chat: '43' }],
    ['it is another account', { user: 'ordinary' }],
    ['the first try kept no mark', { payload: { editionKeys: [] } }],
  ])('does not match when %s', async (_, change) => {
    expect(await check(change)).toBe(false);
  });

  it('never matches without the key', async () => {
    const payload = { pairingMark: pairingMark(FIRST) };
    vi.stubEnv('CIRCLE_DESTINATION_SLOT_KEY', '');
    expect(pairingMark(FIRST)).toBeNull();
    expect(await check({ payload })).toBe(false);
  });
});
