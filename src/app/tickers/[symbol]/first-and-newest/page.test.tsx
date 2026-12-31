// @vitest-environment jsdom
/** "First and newest" as a page: the list, one quarter opened by its address, and what it says when there is nothing to draw. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuarterPair } from '@/lib/sec/first-newest';
import FirstNewestPage, { generateMetadata } from './page';
import FirstNewestPageLoading from './loading';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, read: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  useParams: () => ({ symbol: 'amd' }),
  usePathname: () => '/tickers/AMD/first-and-newest',
}));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.data }) };
});
vi.mock('@/lib/looking-around-server', () => ({ lookingAroundNow: async () => false }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/DemoConversionCta', () => ({ DemoConversionCta: () => null }));
vi.mock('@/components/LoadingWatchdog', () => ({ LoadingWatchdog: () => null }));
vi.mock('@/components/RailRoom', () => ({ RailRoom: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/MoneyOnPage', () => ({ readMoneyOnce: mocks.read }));

const { demoDashboardData } = await import('@/lib/demo-data');
const real = demoDashboardData.signals.map((signal) => ({ ...signal, sample: undefined }));

/** Made-up amounts: the second quarter was changed. */
const filing = (filed: string) => ({ form: '10-Q', filed, accession: `0000000011-${filed.slice(2, 4)}-000001` });
const quarter = (periodStart: string, periodEnd: string, first: number, newest: number): QuarterPair => ({
  periodStart, periodEnd, grossProfit: null, netIncome: null,
  sales: { first: { value: first, filing: filing('2025-10-24') }, newest: { value: newest, filing: filing('2026-10-23') } },
});
const PAIRS = [quarter('2025-04-01', '2025-06-30', 4.3e9, 4.3e9), quarter('2025-07-01', '2025-09-30', 4.6e9, 4.5e9)];
const ok = (pairs?: QuarterPair[]) => ({ state: 'ok', symbol: 'AMD', cik: 11, readAt: '2026-12-25T00:00:00Z', figures: {}, money: { quarter: null, perShare: null, years: [], ...(pairs ? { pairs } : {}) } });

const open = async (query: Record<string, string> = {}, symbol = 'amd') =>
  render(await FirstNewestPage({ params: Promise.resolve({ symbol }), searchParams: Promise.resolve(query) }));
const backs = () => screen.getAllByRole('link', { name: 'Back' }).map((link) => link.getAttribute('href'));

beforeEach(() => {
  mocks.data = { mode: 'supabase', signals: real, portfolio: [], watchlist: [] };
  mocks.read.mockResolvedValue(ok(PAIRS));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('first and newest, as a page', () => {
  it('lists the quarters under its own name, goes back to the stock page, and opens the newest change beside the list on a laptop only', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('First and newest');
    expect(screen.getByText('AMD · as the SEC has them')).toBeTruthy();
    expect(backs()).toEqual(['/tickers/AMD']);
    expect(screen.getByRole('region', { name: 'Sales by quarter' })).toBeTruthy();
    expect(screen.getByTestId('first-newest-quarter').parentElement!.className).toContain('max-xl:hidden');
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith('AMD');
    expect(await generateMetadata({ params: Promise.resolve({ symbol: 'amd' }) })).toEqual({ title: 'First and newest figures for AMD' });
  });

  it('opens the quarter in the address as the phone\'s page, with Back to the list', async () => {
    await open({ figure: 'sales', quarter: '2025-09-30' });
    expect(screen.getByRole('heading', { level: 1, name: 'July to Sept 2025' })).toBeTruthy();
    expect(screen.getByText('AMD · sales')).toBeTruthy();
    expect(backs()).toEqual(['/tickers/AMD/first-and-newest?figure=sales', '/tickers/AMD']);
    expect(screen.getByTestId('first-newest-quarter').parentElement!.className).not.toContain('max-xl:hidden');
  });

  it('opens the list for a figure or a quarter it does not have', async () => {
    await open({ figure: 'grossProfit', quarter: '2019-03-31' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('First and newest');
    expect(screen.getByRole('region', { name: 'Sales by quarter' })).toBeTruthy();
  });

  it('offers another try when the SEC did not answer, or the quarters are not read yet', async () => {
    for (const read of [{ state: 'failed', symbol: 'AMD' }, ok(), { ...ok(), money: null }]) {
      mocks.read.mockResolvedValue(read);
      await open();
      expect(screen.getByText('The SEC did not answer.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      cleanup();
    }
  });

  it('says there are none for a company with no quarters or no accounts, which is not a failure', async () => {
    for (const read of [ok([]), null, { state: 'none', symbol: 'AMD' }]) {
      mocks.read.mockResolvedValue(read);
      await open();
      expect(screen.getByText('No figures to show')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      cleanup();
    }
  });

  it('reads nothing for sample data or a name Lyra does not scan', async () => {
    mocks.data = { mode: 'demo' };
    await open();
    expect(screen.getByText('There are no figures here.')).toBeTruthy();
    cleanup();
    mocks.data = { mode: 'supabase', signals: real };
    await open({}, 'zzzz');
    expect(screen.getByText('Lyra does not scan ZZZZ, so it does not read its accounts.')).toBeTruthy();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('still reads the accounts of a name with no new price, though it has no row', async () => {
    mocks.data = { mode: 'supabase', signals: real, late: [{ symbol: 'WOLF', companyName: 'Wolfspeed', priceDay: '2026-12-24' }] };
    await open({}, 'wolf');
    expect(screen.queryByText(/does not scan/)).toBeNull();
    expect(mocks.read).toHaveBeenCalled();
  });

  it('shows its own head while it loads', async () => {
    render(await FirstNewestPageLoading());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('First and newest');
    expect(backs()).toEqual(['/tickers/AMD']);
  });
});
