/** The worst past result is kept beside the count it belongs to, from the same rows. */
import { expect, it, vi } from 'vitest';

const rows = [['AAA', -21.4], ['BBB', 6], ['CCC', -3]].map(([symbol, return_20d], at) => ({ symbol, return_20d, signal_status: 'strong_setup', signal_candle_time: `2026-0${at + 5}-04T14:30:00Z` }));
vi.mock('@/lib/cache', () => ({ cacheGet: async () => null, cacheSet: async () => undefined }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ from: () => ({ select: () => ({ order: () => ({ range: async () => ({ data: rows, count: rows.length, error: null }) }) }) }) }),
}));

import { readSignalHistory } from '@/lib/signal-history';

it('gives the lowest result of the setups it counted', async () => {
  expect((await readSignalHistory(['strong_setup'])).strong_setup).toMatchObject({ state: 'counted', measured: 3, worst: -21.4 });
});
