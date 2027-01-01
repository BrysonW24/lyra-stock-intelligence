// @vitest-environment jsdom
/** The alert sheet says which hourly close a price level was last read at, which is next, and whose prices they are. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useBookBell, WatchlistAlerts } from '@/components/watchlist/BookAlerts';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));
vi.mock('@/components/LocalTime', () => ({ LocalTime: ({ iso }: { iso: string }) => <time>{iso}</time> }));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-30T17:00:00Z'));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, pushEnabled: true } })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const Bell = ({ symbol }: { symbol: string }) => <>{useBookBell()(symbol)}</>;
async function lines(over: object) {
  const name = { id: 'a', symbol: 'NVDA', targetBuyZone: 140, ...over };
  render(<WatchlistAlerts names={[name]}><Bell symbol={name.symbol} /></WatchlistAlerts>);
  fireEvent.click(await screen.findByRole('button', { name: `Alerts for ${name.symbol}` }));
  return [...document.querySelectorAll('[data-level-checked] > span')].map((line) => line.textContent);
}

it('says the last close read, the next, the market and the source', async () => {
  expect(await lines({ levelBarAt: '2026-12-30T15:30:00Z', levelSetAt: '2026-12-01T00:00:00Z' })).toEqual([
    'Last close read: 2026-12-30T16:30:00.000Z', 'Next close: 2026-12-30T17:30:00.000Z', 'US market hours · Prices: Yahoo Finance',
  ]);
});

it('says so when the level was set after that close, and when a close is late', async () => {
  expect((await lines({ levelBarAt: '2026-12-30T15:30:00Z', levelSetAt: '2026-12-30T16:45:00Z' }))[0]).toBe('No close read since you set it');
  cleanup();
  expect((await lines({ levelBarAt: '2026-12-30T14:30:00Z' }))[1]).toBe('Not read yet: 2026-12-30T16:30:00.000Z');
});

it('claims no time it does not hold, and names the ASX', async () => {
  expect(await lines({ symbol: 'BHP.AX' })).toEqual(['The last close read is not known', 'ASX hours · Prices: Yahoo Finance']);
});

it('says nothing of checks where there is no level', async () => {
  expect(await lines({ targetBuyZone: null, levelBarAt: '2026-12-30T15:30:00Z' })).toEqual([]);
});
