// @vitest-environment jsdom
/** A stock against its industry as a page, and while it loads: its head, the way back, and what it asks for. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import IndustryLoadingPage from './loading';
import IndustryPage, { generateMetadata } from './page';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, shown: vi.fn(), push: vi.fn(), back: vi.fn() }));
vi.mock('next/navigation', () => ({ useParams: () => ({ symbol: 'brk.b' }), usePathname: () => '/tickers/BRK.B/industry', useRouter: () => ({ refresh: () => {}, push: mocks.push, back: mocks.back }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => null, createSupabaseServerClient: async () => null }));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.data }) };
});
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/AgainstIndustry', async (own) => ({
  ...(await own<typeof import('@/components/tickers/AgainstIndustry')>()),
  AgainstIndustryPage: (props: Record<string, unknown>) => { mocks.shown(props); return <p>the comparison</p>; },
  IndustrySub: ({ symbol }: { symbol: string }) => <>{symbol} · semiconductors</>,
}));

const { demoDashboardData } = await import('@/lib/demo-data');
const open = async () => render(await IndustryPage({ params: Promise.resolve({ symbol: 'amd' }) }));

beforeEach(() => { mocks.data = { mode: 'supabase', signals: demoDashboardData.signals.map((signal) => ({ ...signal, sample: undefined })) }; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('is headed by what it compares, and goes back to the stock when it was opened from a link', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Against its industry');
  expect(screen.getByText('AMD · semiconductors')).toBeTruthy();
  expect(mocks.shown.mock.lastCall![0]).toMatchObject({ symbol: 'AMD' });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/tickers/AMD');
  expect(await generateMetadata({ params: Promise.resolve({ symbol: 'amd' }) })).toEqual({ title: 'AMD against its industry' });
});

it('compares nothing where Lyra\u2019s own scan is not running', async () => {
  mocks.data = { mode: 'solo' };
  await open();
  expect(mocks.shown).not.toHaveBeenCalled();
  expect(screen.getByText('No comparison here.')).toBeTruthy();
});

it('loads as itself: the name and the way back, and no figure', async () => {
  render(await IndustryLoadingPage());
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Against its industry');
  expect(screen.getByText('BRK.B')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Against its industry' }).textContent).toBe('');
});
