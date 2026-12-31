// @vitest-environment jsdom
/** The alert sheet says when a price level is told, and only for a name that has one. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBookBell, WatchlistAlerts } from '@/components/watchlist/BookAlerts';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notifications/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Bells() {
  const bell = useBookBell();
  return <>{bell('NVDA')}{bell('AMD')}</>;
}

it('gives the rule beside a level, and nothing where no level is set', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, pushEnabled: true } }));
  const names = [{ id: 'a', symbol: 'NVDA', companyName: 'NVIDIA', targetBuyZone: 140 }, { id: 'b', symbol: 'AMD', companyName: 'Advanced Micro Devices' }];
  render(<WatchlistAlerts names={names}><Bells /></WatchlistAlerts>);
  fireEvent.click(await screen.findByRole('button', { name: 'Alerts for NVDA' }));
  const rule = 'Comes when an hourly close reaches or passes your level, and again once the price has gone back and reached it again, at most once in 12 hours each way.';
  expect(screen.getByText(rule)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Alerts for AMD' }));
  expect(screen.getByText('No level set')).toBeTruthy();
  expect(screen.queryByText(rule)).toBeNull();
});
