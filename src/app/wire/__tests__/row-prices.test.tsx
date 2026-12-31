// @vitest-environment jsdom
/** The price on a row of Latest news is the scan's own, for a name the scan holds. An example's is never shown as a real one. */
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WirePage from '@/app/wire/page';
import { demoDashboardData } from '@/lib/demo-data';

const reads = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => reads.data }));
vi.mock('@/lib/intelligence-live', () => ({
  getIntelligenceLive: async () => ({
    source: 'live',
    updatedAt: '2026-12-10T22:10:00Z',
    feed: ['NVDA', 'RKLB'].map((ticker) => ({ headline: `${ticker} in the news`, tickers: [ticker], publishedAt: '2026-12-10T20:00:00Z', sentiment: 'neutral', sourceName: 'Example Newswire', sourceUrl: `https://example.com/${ticker}` })),
  }),
}));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => ({ source: 'live', events: [] }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));

afterEach(cleanup);

const scanned = (over: Record<string, unknown>) => ({ ...demoDashboardData.signals[0], symbol: 'NVDA', sample: false, close: 182.4, priceChange1d: 1.24, ...over });
const page = async (signals: unknown[]) => {
  reads.data = { mode: 'supabase', generatedFrom: 'supabase', signalChanges: [], portfolio: [], watchlist: [], tickers: [{ symbol: 'NVDA', companyName: 'Nvidia', category: 'semiconductors' }], signals };
  const { container } = render(await WirePage());
  return { row: (ticker: string) => screen.getByRole('link', { name: new RegExp(`^${ticker}`) }).textContent!.replace(/\s+/g, ' '), foot: container.textContent!.replace(/\s+/g, ' ') };
};

describe('the price on a row', () => {
  it('is the scanned one with its move, and none for a name the scan does not hold', async () => {
    const { row, foot } = await page([scanned({})]);
    expect(row('NVDA')).toContain('NVDA Nvidia US$182.40 +1.2%');
    expect(row('RKLB')).toMatch(/^RKLB RKLB in the news/);
    expect(foot).toContain('Prices: Yahoo Finance');
  });

  it.each([['an example', { sample: true }], ['a price that was not read', { close: Number.NaN }]])('is left out for %s', async (_what, over) => {
    const { row, foot } = await page([scanned(over)]);
    expect(row('NVDA')).not.toContain('US$');
    expect(foot).not.toContain('Prices: Yahoo Finance');
  });

  it('says its move was not read, in place of a flat day', async () => {
    const { row } = await page([scanned({ priceChange1d: Number.NaN })]);
    expect(row('NVDA')).toContain('US$182.40 Move not read');
  });
});
