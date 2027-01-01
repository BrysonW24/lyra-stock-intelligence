// @vitest-environment jsdom
/**
 * /comparison as the server builds it: the page for a visitor, and explore-comparison.html's third
 * frame when the scan could not be read.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => '/comparison' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
// The daily prices have not come back.
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => new Promise(() => {}) }));
vi.mock('@/lib/data', () => ({ getDashboardData: vi.fn() }));
vi.mock('@/lib/comparison-company', () => ({ readComparedCompanies: vi.fn(async () => ({ companies: {}, unread: null })) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));

import ComparisonPage from '@/app/comparison/page';
import { readComparedCompanies } from '@/lib/comparison-company';
import { getDashboardData } from '@/lib/data';
import { demoDashboardData } from '@/lib/demo-data';
import type { DashboardData } from '@/types/scanner';

beforeEach(() => installMemoryStorage());
afterEach(cleanup);

/** What Production hands a visitor: mode supabase and an empty portfolio. */
const visitor = (over: Partial<DashboardData> = {}): DashboardData => ({ ...demoDashboardData, mode: 'supabase', portfolio: [], ...over });

const opened = (name?: string) => ({ searchParams: Promise.resolve(name === undefined ? {} : { name }) });

describe('/comparison', () => {
  it('asks a visitor with no holdings to pick two names', async () => {
    vi.mocked(getDashboardData).mockResolvedValue(visitor());
    render(await ComparisonPage(opened()));
    expect(screen.getByText('Up to six names, side by side')).toBeTruthy();
    expect(screen.getByText('Pick two names to compare.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(screen.getByLabelText('Add a name')).toBeTruthy();
  });

  it('opens with the stock a link names already chosen, and goes back to where the reader came from', async () => {
    const [first] = demoDashboardData.signals;
    vi.mocked(getDashboardData).mockResolvedValue(visitor());
    render(await ComparisonPage(opened(first!.symbol.toLowerCase())));
    expect(within(screen.getByRole('region', { name: 'Chosen names' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: `Remove ${first!.symbol}` })).toBeTruthy();
    expect(screen.getByText('Add one more name to compare.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Back' })).toBeNull();
  });

  it('hands the page each company\'s own figures, read for the names in the scan', async () => {
    const signals = demoDashboardData.signals.slice(0, 2).map((signal) => ({ ...signal, sample: false }));
    const [first, second] = signals;
    vi.mocked(getDashboardData).mockResolvedValue(visitor({ signals, portfolio: [first!, second!].map(({ symbol }) => ({ ...demoDashboardData.portfolio[0]!, symbol })) }));
    vi.mocked(readComparedCompanies).mockResolvedValueOnce({ companies: { [first!.symbol]: { priceToProfit: 31.2, loss: false, salesGrowth: 12, operatingMargin: 24, yearTo: '2026-09-30', report: { form: '10-K', filed: '2026-11-01' } } }, unread: 'P/E, sales growth and margin' });
    render(await ComparisonPage(opened()));
    expect(vi.mocked(readComparedCompanies).mock.calls.at(-1)![0]).toBe(signals);
    expect(within(screen.getByRole('table', { name: /side by side/ })).getByText('31.2')).toBeTruthy();
    expect(screen.getByText('P/E, sales growth and margin did not load.')).toBeTruthy();
  });

  it.each(['NOTSCANNED', '<b>AMD</b>', ''])('chooses nothing for a link that names %j', async (name) => {
    vi.mocked(getDashboardData).mockResolvedValue(visitor());
    render(await ComparisonPage(opened(name)));
    expect(screen.getByText('Pick two names to compare.')).toBeTruthy();
  });

  it('says the page did not load when the scan could not be read: no field, no "pick two", Try again', async () => {
    // A failed live read: mode stays supabase, the lists are empty and `unavailable` is set.
    vi.mocked(getDashboardData).mockResolvedValue(visitor({ signals: [], tickers: [], unavailable: true }));
    render(await ComparisonPage(opened()));
    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
    expect(within(screen.getByRole('alert')).getByText('This page did not load.')).toBeTruthy();
    expect(within(screen.getByRole('alert')).getByText('Nothing is shown rather than something out of date.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByLabelText('Add a name')).toBeNull();
    expect(screen.queryByText('Pick two names to compare.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use my portfolio' })).toBeNull();
  });
});
