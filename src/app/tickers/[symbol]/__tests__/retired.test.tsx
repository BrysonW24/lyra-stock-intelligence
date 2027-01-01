/** A copy with no database still knows which names were retired by hand, and says so. */
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TickerNotScanned } from '@/components/TickerNotScanned';

vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ mode: 'solo', signals: [], tickers: [] }) }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: async () => ({ feed: [], source: 'sample' }) }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => ({ events: [], source: 'sample' }) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => null }));
const lookup = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
vi.mock('@/lib/market/quote', () => ({ lookupMarketQuote: lookup }));

import TickerPage from '../page';

/** Every element the page itself writes, at any depth. */
const within = (node: ReactNode): ReactElement[] =>
  Children.toArray(node).flatMap((child) => (isValidElement<{ children?: ReactNode }>(child) ? [child, ...within(child.props.children)] : []));

const notScanned = async (symbol: string) => {
  const page = (await TickerPage({ params: Promise.resolve({ symbol }), searchParams: Promise.resolve({}) })) as ReactElement<{
    children: ReactNode;
  }>;
  const panel = within(page.props.children).find((child) => child.type === TickerNotScanned);
  if (!isValidElement<{ retired?: boolean; priceRead?: { valid: boolean } | null }>(panel)) throw new Error('TickerNotScanned missing');
  return panel.props;
};

describe('Solo ticker page for a name Lyra stopped covering', () => {
  it('says it is no longer covered', async () => {
    expect((await notScanned('anss')).retired).toBe(true);
  });

  it('says an unknown name is only not scanned', async () => {
    expect((await notScanned('ZZZZ')).retired).toBe(false);
  });

  it('keeps apart a symbol the price source has nothing under and a read that did not come back', async () => {
    // The source answered: it has nothing under this symbol.
    lookup.mockResolvedValueOnce({ valid: false, notFound: true, symbol: 'ZZZZ', price: null, error: 'No dated market price found for ZZZZ.' });
    expect((await notScanned('ZZZZ')).priceRead).toEqual({ valid: false });
    // The source did not answer (a timeout, a 429, a 5xx): the lookup gives "not valid" without that answer.
    lookup.mockResolvedValueOnce({ valid: false, symbol: 'CBA.AX', price: null, error: 'No dated market price found for CBA.AX.' });
    expect((await notScanned('CBA.AX')).priceRead).toBeNull();
    lookup.mockRejectedValueOnce(new Error('the lookup itself failed'));
    expect((await notScanned('ZZZZ')).priceRead).toBeNull();
  });

  it('asks for the closes of the listing its price is for, and for none without a price', async () => {
    const { chart, doing } = await notScanned('ZZZZ') as { chart?: unknown; doing?: unknown };
    expect([chart, doing]).toEqual([undefined, undefined]);
    lookup.mockResolvedValueOnce({ valid: true, symbol: 'EXM.AX', price: 4.2, currency: 'AUD', sessionDate: '2026-12-31', source: 'Yahoo Finance' });
    const shown = await notScanned('EXM') as unknown as Record<'chart' | 'doing', ReactElement<{ children: ReactElement<Record<string, unknown>> }>>;
    expect(shown.chart.props.children.props).toMatchObject({ symbol: 'EXM.AX', currency: 'AUD', solo: true, paid: null });
    expect(shown.doing.props.children.props).toEqual({ symbol: 'EXM.AX', rowsShown: false });
  });
});
