/** A switched-off ticker still returns prices, for whatever now trades under those letters: the drawer says it is retired and never scores it. */
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const build = vi.hoisted(() => vi.fn(async (_symbol: string) => null));
vi.mock('@/lib/live-signals', () => ({ buildLiveSignal: build }));
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({ select: () => ({ eq: (column: string, value: unknown) => ({ limit: async () => ({ data: [{ symbol: 'OFFX', is_active: false }, { symbol: 'AAAX', is_active: true }].filter((row) => row[column as 'is_active'] === value), error: null }) }) }) }),
  }),
}));

import { GET } from '../[symbol]/route';

const ask = async (symbol: string) => (await GET(new NextRequest(`http://lyra.test/api/signals/${symbol}`), { params: Promise.resolve({ symbol }) })).json();
beforeEach(() => build.mockClear());

it('says a switched-off ticker is retired, however it is typed, and scores nothing', async () => {
  expect(await ask('OFFX')).toEqual({ ok: false, reason: 'retired' });
  expect(await ask('offx')).toEqual({ ok: false, reason: 'retired' });
  expect(build).not.toHaveBeenCalled();
});

it('scores one that is on', async () => {
  expect(await ask('AAAX')).toEqual({ ok: false, reason: 'unavailable' });
  expect(build).toHaveBeenCalledWith('AAAX');
});
