// @vitest-environment jsdom
/** All coverage as a page, and while it loads: its head, the way back, and its switch. */
import { cleanup, render, screen } from '@testing-library/react';
import { Suspense, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CoverageLoadingPage from './loading';
import CoveragePage, { generateMetadata } from './page';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, shown: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ symbol: 'brk.b' }), usePathname: () => '/tickers/BRK.B/coverage', useRouter: () => ({ refresh: () => {}, push: () => {} }),
  redirect: (to: string) => { throw new Error(`sent to ${to}`); },
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => null, createSupabaseServerClient: async () => null }));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.data }) };
});
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/Coverage', async (own) => ({
  ...(await own<typeof import('@/components/tickers/Coverage')>()),
  Coverage: (props: Record<string, unknown>) => { mocks.shown(props); return <p>the coverage</p>; },
}));

const { demoDashboardData } = await import('@/lib/demo-data');
const open = async (symbol = 'amd') => render((<Suspense>{await CoveragePage({ params: Promise.resolve({ symbol }) })}</Suspense>) as ReactElement);

beforeEach(() => {
  vi.stubEnv('NEWS_COUNTS_ENABLED', undefined);
  mocks.data = { mode: 'supabase', signals: demoDashboardData.signals.map((signal) => ({ ...signal, sample: undefined })) };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe('all coverage, as a page', () => {
  it('is headed by the name, says the company, and goes back to its stock page', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AMD in the news');
    expect(screen.getByText(demoDashboardData.signals.find((row) => row.symbol === 'AMD')!.companyName)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
    expect(mocks.shown.mock.lastCall![0]).toMatchObject({ symbol: 'AMD' });
    expect(await generateMetadata({ params: Promise.resolve({ symbol: 'amd' }) })).toEqual({ title: 'All coverage of AMD' });
  });

  it('opens the stock page with an explicit setting other than 1, and reads nothing', async () => {
    for (const value of ['', '0', 'true']) {
      vi.stubEnv('NEWS_COUNTS_ENABLED', value);
      await expect(open()).rejects.toThrow('sent to /tickers/AMD');
    }
    expect(mocks.shown).not.toHaveBeenCalled();
  });

  it('counts nothing for a copy with no database', async () => {
    mocks.data = { mode: 'solo' };
    await open();
    expect(mocks.shown).not.toHaveBeenCalled();
  });

  it('loads as itself: the name and the way back, and no figure', async () => {
    render(await CoverageLoadingPage());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('BRK.B in the news');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/BRK.B');
    expect(screen.getByTestId('coverage-loading').textContent).not.toMatch(/\d/);
  });
});
