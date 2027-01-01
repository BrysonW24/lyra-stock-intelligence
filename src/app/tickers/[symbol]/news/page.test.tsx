// @vitest-environment jsdom
/** What the news page hands its pictures: the pick in the address, and only what this reader may be told they hold. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewsPage, { generateMetadata } from './page';

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, shown: vi.fn(), limits: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  redirect: (to: string) => { throw new Error(`sent to ${to}`); },
}));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.data }) };
});
vi.mock('@/lib/next-reader', () => ({ getAccountLimits: mocks.limits }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/tickers/InTheNews', async (own) => ({
  ...(await own<typeof import('@/components/tickers/InTheNews')>()),
  InTheNews: (props: Record<string, unknown>) => { mocks.shown(props); return <p>the pictures</p>; },
}));

const { demoDashboardData } = await import('@/lib/demo-data');
const real = demoDashboardData.signals.map((signal) => ({ ...signal, sample: undefined }));
const holding = { ...demoDashboardData.portfolio[0]!, symbol: 'AMD', splitCheck: undefined, splitUnclear: undefined, retired: undefined };
const open = async (query: Record<string, string | string[]> = {}, symbol = 'amd') =>
  render(await NewsPage({ params: Promise.resolve({ symbol }), searchParams: Promise.resolve(query) }));
const shown = () => mocks.shown.mock.lastCall![0] as { symbol: string; pick: unknown; mine: unknown; risks: unknown[]; ask: { question: string } | null; group: { name: string; symbols: string[] } | null };

beforeEach(() => { vi.stubEnv('NEWS_COUNTS_ENABLED', undefined); mocks.data = { mode: 'supabase', signals: real, portfolio: [], watchlist: [] }; mocks.limits.mockResolvedValue(null); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe('one company in the news, as a page', () => {
  it('is headed by the company, goes back to its stock page, and asks one question', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(real.find((row) => row.symbol === 'AMD')!.companyName);
    expect(screen.getByText('AMD · in the news')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/AMD');
    expect(shown()).toMatchObject({ symbol: 'AMD', pick: null, ask: { question: 'What is happening with AMD?' } });
    expect(await generateMetadata({ params: Promise.resolve({ symbol: 'amd' }), searchParams: Promise.resolve({}) })).toEqual({ title: 'AMD in the news' });
  });

  it('opens the stock page with an explicit setting other than 1, and counts nothing', async () => {
    for (const value of ['', '0', 'true', 'on']) {
      vi.stubEnv('NEWS_COUNTS_ENABLED', value);
      await expect(open()).rejects.toThrow('sent to /tickers/AMD');
    }
    expect(mocks.shown).not.toHaveBeenCalled();
  });

  it('reads the pick from the address, the first of a word given twice', async () => {
    await open({ day: '2026-12-17' });
    expect(shown().pick).toEqual({ day: '2026-12-17' });
    await open({ outlet: ['Wire', 'Ledger'] });
    expect(shown().pick).toEqual({ outlet: 'Wire' });
    await open({ all: '1' });
    expect(shown().pick).toEqual({ all: true });
  });

  it('tells an account what it holds, and that its limits were not read when they were not', async () => {
    mocks.data = { ...mocks.data, portfolio: [{ ...holding, portfolioWeight: 6.2, currencyWeight: undefined }] };
    await open();
    expect(shown().mine).toEqual({ pct: 6.2, of: null });
    expect(JSON.stringify(shown().risks)).toContain('Your own limits were not checked');
  });

  it('says not held only to an account, and never when the holdings were not read', async () => {
    await open();
    expect(shown().mine).toBe('none');
    expect(mocks.limits).not.toHaveBeenCalled();
    mocks.data = { ...mocks.data, unavailable: true };
    await open();
    expect(shown().mine).toBe('unread');
    mocks.data = { ...mocks.data, unavailable: false, lookAround: true };
    await open();
    expect(shown().mine).toBeNull();
  });

  it('sets it beside the US companies of its own group, and beside none when its group is not one Lyra names', async () => {
    const [amd] = demoDashboardData.tickers.filter((row) => row.symbol === 'AMD');
    const named = (symbol: string, category: string) => ({ ...amd!, symbol, category });
    mocks.data = { ...mocks.data, tickers: [amd!, named('MU', amd!.category), named('BRN.AX', amd!.category), named('KO', 'software')] };
    await open();
    expect(shown().group).toEqual({ name: 'Semiconductors', symbols: ['AMD', 'MU'] });
    mocks.data = { ...mocks.data, tickers: [named('AMD', 'unknown'), named('MU', 'unknown')] };
    await open();
    expect(shown().group).toBeNull();
  });

  it('counts nothing for an example, which has no kept stories', async () => {
    mocks.data = { mode: 'demo' };
    await open();
    expect(mocks.shown).not.toHaveBeenCalled();
    expect(screen.getByText('No stories to count')).toBeTruthy();
  });
});
