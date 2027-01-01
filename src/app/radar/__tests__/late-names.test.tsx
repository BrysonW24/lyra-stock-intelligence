// @vitest-environment jsdom
/** Today's scan, the whole page: a name taken out of the ranking is always on it, however old the scan is. */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { DashboardData, SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const read = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('@/lib/data', async (original) => ({ ...(await original<typeof import('@/lib/data')>()), getDashboardData: async () => read.data }));
vi.mock('@/lib/market/scan-list', () => ({ readScanList: async () => null }));
vi.mock('@/lib/market/up-the-list-read', () => ({ readUpTheList: async () => null }));
vi.mock('@/lib/market/against-industry-read', () => ({ readIndustryMoves: async () => ({}) }));
vi.mock('@/lib/watch-lines', () => ({ readScanLines: async () => ({}) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import RadarPage from '@/app/radar/page';

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
});
afterEach(cleanup);

const row = (symbol: string, late = false): SignalRow => ({ ...demoDashboardData.signals[0]!, symbol, companyName: `${symbol} Inc`, sample: false, ...(late ? { late: true as const } : {}) });
async function radar(hoursAgo: number, signals = [row('NVDA'), row('WOLF', true)]) {
  read.data = {
    ...demoDashboardData, mode: 'supabase', generatedFrom: 'supabase', signals,
    late: [{ symbol: 'WOLF', companyName: 'WOLF Inc', priceDay: '2026-12-24' }],
    latestRun: { ...demoDashboardData.latestRun, status: 'success', finishedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), late: { names: ['WOLF'], of: 2 } },
  } satisfies DashboardData;
  render(<>{await RadarPage({ searchParams: Promise.resolve({}) })}</>);
}
const listed = () => within(screen.getByRole('region', { name: 'Not ranked' })).getByText('Price from 24 Dec');
const counted = () => document.querySelector('[data-up-to-date]')?.textContent;

it('counts and lists it while the scan is fresh', async () => {
  await radar(0.2);
  expect(listed()).toBeTruthy();
  expect(counted()).toBe('1 of 2 up to date');
});

it('still lists it on a scan three hours old, and leaves the count to the old scan\'s own words', async () => {
  await radar(3);
  expect(listed()).toBeTruthy();
  expect(counted()).toBeUndefined();
  cleanup();
  await radar(3, [row('WOLF', true)]);
  expect(listed()).toBeTruthy();
  expect(screen.queryByText('The scan has not scored any names yet.')).toBeNull();
});

it('opens it from Home\'s link on an old scan', async () => {
  window.history.replaceState(null, '', '/radar?show=behind');
  await radar(3);
  expect(within(await screen.findByRole('dialog', { name: 'Not ranked, 1' })).getByText('Price from 24 Dec')).toBeTruthy();
});
