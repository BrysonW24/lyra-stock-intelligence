// @vitest-environment jsdom
/** The page behind the fair-value card: off unless its switch is on, headed by the company, and never an estimate for a sample. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_VIEW } from '@/components/tickers/fair-value-example';
import { FairValueCard } from '@/components/tickers/FairValueCard';
import FairValuePage, { generateMetadata } from './page';
import FairValuePageLoading from './loading';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, asked: vi.fn(), read: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  useParams: () => ({ symbol: 'amd' }),
  usePathname: () => '/tickers/AMD/fair-value',
  redirect: (to: string) => { throw new Error(`sent to ${to}`); },
}));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => { mocks.asked(); return { ...demoDashboardData, ...mocks.data }; } };
});
vi.mock('@/lib/looking-around-server', () => ({ lookingAroundNow: async () => false }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/DemoConversionCta', () => ({ DemoConversionCta: () => null }));
vi.mock('@/components/LoadingWatchdog', () => ({ LoadingWatchdog: () => null }));
vi.mock('@/components/RailRoom', () => ({ RailRoom: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/FairValueOnPage', () => ({ readFairValueOnce: mocks.read }));

const { demoDashboardData } = await import('@/lib/demo-data');
const real = demoDashboardData.signals.map((signal) => ({ ...signal, sample: undefined }));
const AMD = real.find((row) => row.symbol === 'AMD')!.companyName;
const props = (symbol = 'amd') => ({ params: Promise.resolve({ symbol }) });
const open = async (symbol?: string) => render(await FairValuePage(props(symbol)));
const fromCard = async (basis: string | string[]) => render(await FairValuePage({ ...props(), searchParams: Promise.resolve({ basis }) }));

beforeEach(() => {
  vi.stubEnv('FAIR_VALUE_ENABLED', '1');
  mocks.data = { mode: 'supabase', signals: real, portfolio: [], watchlist: [] };
  mocks.read.mockResolvedValue(EXAMPLE_VIEW);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe('how a fair-value estimate was worked out, as a page', () => {
  it('is headed by what it is, the company and the day, and goes back to the stock page', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How this was worked out');
    expect(screen.getByText(`${AMD}, 24 Dec 2026`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith('AMD', AMD, real);
    expect(screen.getByRole('region', { name: 'The assumptions' })).toBeTruthy();
    expect(await generateMetadata(props())).toEqual({ title: "How AMD's estimate was worked out" });
  });

  it('opens the stock page unless its switch is exactly 1, and reads nothing', async () => {
    for (const value of ['', '0', 'true', 'on']) {
      vi.stubEnv('FAIR_VALUE_ENABLED', value);
      await expect(open()).rejects.toThrow('sent to /tickers/AMD');
    }
    expect(mocks.asked).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('offers another try when the figures could not be read', async () => {
    mocks.read.mockResolvedValue('unread');
    await open();
    expect(screen.getByText('The estimate did not load.')).toBeTruthy();
    expect(screen.getByText(AMD)).toBeTruthy();
  });

  it('compares the card marker with the new read, leaving matched figures and old bookmarks available', async () => {
    const current = { ...EXAMPLE_VIEW, basis: 'b'.repeat(24), value: { ...EXAMPLE_VIEW.value, symbol: 'AMD' } };
    mocks.read.mockResolvedValue(current);
    const card = render(<FairValueCard view={current} />);
    const href = screen.getByRole('link', { name: 'How this was worked out' }).getAttribute('href')!;
    expect(href).toBe(`/tickers/AMD/fair-value?basis=${current.basis}`);
    card.unmount();
    await fromCard(new URL(href, 'https://example.test').searchParams.get('basis')!);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.queryByText(/no longer match/)).toBeNull();
  });

  it('withholds a different calculation until the reader selects a new check', async () => {
    mocks.read.mockResolvedValue({ ...EXAMPLE_VIEW, basis: 'b'.repeat(24) });
    const changed = await fromCard('a'.repeat(24));
    expect(screen.getByText('The figures no longer match the stock page.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
    expect(screen.getByRole('link', { name: 'Check the latest figures' }).getAttribute('href')).toBe('/tickers/AMD/fair-value');
    changed.unmount();
    await open();
    expect(screen.getByRole('table')).toBeTruthy();
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });

  it('does not use forged or repeated markers as prices or as a reason to bypass a failed read', async () => {
    mocks.read.mockResolvedValueOnce('industries_unread');
    await fromCard(['900', '1200']);
    expect(screen.getByText('Lyra could not check which companies share this industry.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText(/no longer match/)).toBeNull();
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith('AMD', AMD, real);
  });

  it('does not say a previously priced company was never scanned', async () => {
    mocks.data = { mode: 'supabase', signals: [], tickers: [] };
    await fromCard('a'.repeat(24));
    expect(screen.getByText('Lyra no longer has a price for AMD in this scan.')).toBeTruthy();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('offers another try when Lyra\'s own prices could not be read, and does not say it has none', async () => {
    mocks.data = { mode: 'supabase', unavailable: true, signals: [], tickers: [] };
    await open();
    expect(screen.getByText('The estimate did not load.')).toBeTruthy();
    expect(screen.queryByText(/no price/)).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('answers for a name that is not on the scan before any read', async () => {
    await open('zzzz');
    expect(screen.getByText('There is no estimate here.')).toBeTruthy();
    expect(screen.getByText('Lyra does not scan ZZZZ, so it has no price to set beside a range.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/ZZZZ');
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('says a name with no new price has none, not that it is not scanned', async () => {
    mocks.data = { ...mocks.data, late: [{ symbol: 'WOLF', companyName: 'Wolfspeed', priceDay: '2026-12-24' }] };
    await open('wolf');
    expect(screen.getByText('Lyra has no new price for WOLF, so there is nothing to set beside a range.')).toBeTruthy();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('works nothing out for sample data', async () => {
    mocks.data = { mode: 'demo' };
    await open();
    mocks.data = { mode: 'supabase', signals: real.map((row) => ({ ...row, sample: true })) };
    await open();
    expect(screen.getAllByText('There is no estimate here.')).toHaveLength(2);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('keeps its head and the way back while it loads', async () => {
    render(await FairValuePageLoading());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How this was worked out');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
    expect(screen.getByRole('status').textContent).toBe('Working out the ranges');
  });
});
