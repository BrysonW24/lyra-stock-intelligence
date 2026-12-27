// @vitest-environment jsdom
/** Today's scan: a name with no group on file shows its company alone, never "Costco · unknown". */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { DashboardData } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const read = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('@/lib/data', async (original) => ({ ...(await original<typeof import('@/lib/data')>()), getDashboardData: async () => read.data }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import RadarPage from '@/app/radar/page';

beforeEach(() => installMemoryStorage());
afterEach(cleanup);

it('leaves an unknown group out, and keeps one it knows', async () => {
  const [first, second] = demoDashboardData.signals;
  const ticker = (symbol: string, companyName: string, category: string) => ({ ...demoDashboardData.tickers[0]!, symbol, companyName, category });
  read.data = {
    ...demoDashboardData,
    signals: [{ ...first!, symbol: 'COST', companyName: 'Costco' }, { ...second!, symbol: 'CRWD', companyName: 'CrowdStrike' }],
    tickers: [ticker('COST', 'Costco', 'unknown'), ticker('CRWD', 'CrowdStrike', 'cybersecurity')],
  } satisfies DashboardData;
  render(<>{await RadarPage({ searchParams: Promise.resolve({}) })}</>);
  expect(screen.getAllByText(/CrowdStrike · Cybersecurity/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Costco/).length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toMatch(/unknown/i);
});
