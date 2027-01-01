// @vitest-environment jsdom
/** Who is counted as a page, and while it loads: its head, the way back, and what it asks for. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CountedLoadingPage from './loading';
import WhoIsCountedPage, { generateMetadata } from './page';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, shown: vi.fn(), push: vi.fn(), back: vi.fn() }));
vi.mock('next/navigation', () => ({ useParams: () => ({ symbol: 'brk.b' }), usePathname: () => '/tickers/BRK.B/counted', useRouter: () => ({ refresh: () => {}, push: mocks.push, back: mocks.back }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => null, createSupabaseServerClient: async () => null }));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.data }) };
});
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/PriceSpreadCard', async (own) => ({
  ...(await own<typeof import('@/components/tickers/PriceSpreadCard')>()),
  CountedPage: (props: Record<string, unknown>) => { mocks.shown(props); return <p>the counts</p>; },
  CountedSub: ({ symbol }: { symbol: string }) => <>{symbol} · price against profit</>,
}));

const open = async () => render(await WhoIsCountedPage({ params: Promise.resolve({ symbol: 'amd' }) }));

beforeEach(() => { mocks.data = { mode: 'supabase' }; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('is headed by what it says, and goes back to the stock when it was opened from a link', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Who is counted');
  expect(screen.getByText('AMD · price against profit')).toBeTruthy();
  expect(mocks.shown.mock.lastCall![0]).toMatchObject({ symbol: 'AMD' });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/tickers/AMD');
  expect(await generateMetadata({ params: Promise.resolve({ symbol: 'amd' }) })).toEqual({ title: 'AMD: who is counted' });
});

it('counts nobody where Lyra\u2019s own scan is not running', async () => {
  mocks.data = { mode: 'solo' };
  await open();
  expect(mocks.shown).not.toHaveBeenCalled();
  expect(screen.getByText('No comparison here')).toBeTruthy();
});

it('loads as itself: the name and the way back, and no figure', async () => {
  render(await CountedLoadingPage());
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Who is counted');
  expect(screen.getByText('BRK.B')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
});
