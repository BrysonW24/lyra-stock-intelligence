/** Undo from Changes Lyra made: the routes say which failures may still have gone through, so the page can look. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({ error: null as { code: string; message: string } | null }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    const row: Record<string, unknown> = {
      select: () => row,
      eq: () => row,
      update: () => row,
      maybeSingle: async () => ({ data: { side: 'buy' }, error: null }),
      then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: null, error: db.error }).then(done),
    };
    return { auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) }, from: () => row, rpc: async () => ({ data: null, error: db.error }) };
  },
  createSupabaseServiceClient: () => null,
}));
vi.mock('@/lib/supabase/ticker', () => ({ ensureTickerExists: async () => ({ ok: true, symbol: 'ADBE' }) }));
vi.mock('@/lib/twin/state-at-add', () => ({ stateAtAdd: async () => null }));

import { DELETE as undoTrade } from '@/app/api/trades/route';
import { DELETE as removeWatched } from '@/app/api/watchlist/route';

const undo = async (route: typeof undoTrade, path: string) => {
  const response = await route(new NextRequest(`http://localhost/api/${path}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'row-1' }) }));
  return (await response.json()) as { ok: boolean; unsure?: boolean; error?: string };
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([['a trade', undoTrade, 'trades'], ['a watched name', removeWatched, 'watchlist']] as const)('undoing %s', (_what, route, path) => {
  it.each([['', 'TypeError: fetch failed'], ['08006', 'connection failure']])('says it could not be confirmed when the answer was lost, with the code "%s"', async (code, message) => {
    db.error = { code, message };
    const lost = await undo(route, path);
    expect(lost).toMatchObject({ ok: false, unsure: true });
    expect(lost.error).toMatch(/could not confirm/);
  });

  it('is sure of a refusal', async () => {
    db.error = { code: '42501', message: 'permission denied' };
    const refused = await undo(route, path);
    expect(refused.ok).toBe(false);
    expect(refused.unsure).toBeUndefined();
    expect(refused.error).not.toMatch(/could not confirm|permission denied/);
  });
});
