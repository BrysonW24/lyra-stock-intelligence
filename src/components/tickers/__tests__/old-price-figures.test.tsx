/** A stored figure that a share price sets is not shown once the comparison under it would refuse the same row. */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ row: {} as Record<string, unknown> }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [query.row], error: null }) }) }) }) }),
  }),
}));

import { FundamentalsPanel, fundamentalsLines } from '@/components/tickers/TickerFundamentals';
import { getTickerFundamentals } from '@/lib/fundamentals-live';
import { multiplesSince } from '@/lib/price-context';

const NOW = new Date('2026-12-20T09:00:00Z');
const LEFT_OUT = 'Market cap and price ratios are left out because the last read is more than a week old.';

async function readOn(snapshot_date: string, more: Record<string, unknown> = {}) {
  query.row = {
    symbol: 'NVDA', snapshot_date, market_cap: '3100.5', revenue_growth_yoy: 126, gross_margin: '71.2', pe: 52.3, price_to_sales: '28.4',
    source_name: 'Finnhub company profile and metrics, market value in USD, country US', ...more,
  };
  const read = await getTickerFundamentals('NVDA', NOW);
  if (read.status !== 'ok') throw new Error(read.status);
  return { figures: read.fundamentals, html: renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={read} />) };
}

describe('company figures set by a share price', () => {
  beforeEach(() => { query.row = {}; });

  it('are shown up to the day the comparison still counts', async () => {
    expect(multiplesSince(NOW)).toBe('2026-12-13');
    const { figures, html } = await readOn('2026-12-13T22:20:00Z');
    expect(figures).toMatchObject({ marketCapBillions: 3100.5, pe: 52.3, priceToSales: 28.4 });
    expect(html).not.toContain(LEFT_OUT);
  });

  it('are left out a day later, with the reason, and growth and margins stay under their own date', async () => {
    const { figures, html } = await readOn('2026-12-12T22:20:00Z');
    expect(figures).toMatchObject({ marketCapBillions: null, pe: null, priceToSales: null, revenueGrowthPct: 126, grossMarginPct: 71.2, snapshotDate: '2026-12-12' });
    expect(html).toContain(LEFT_OUT);
    expect(html).not.toContain('52.3x');
    expect(html).toContain('Revenue growth');
  });

  it('are not said to be left out when the row had none', async () => {
    const { html } = await readOn('2026-12-01', { market_cap: null, pe: null, price_to_sales: null });
    expect(html).not.toContain(LEFT_OUT);
  });

  it('leave growth and margins standing for 120 days, then nothing in the row is shown and the day is said', async () => {
    const { figures } = await readOn('2026-08-23');
    expect(figures).toMatchObject({ revenueGrowthPct: 126, grossMarginPct: 71.2, pe: null });

    query.row = { ...query.row, snapshot_date: '2026-08-22' };
    const old = await getTickerFundamentals('NVDA', NOW);
    expect(old).toEqual({ status: 'old', day: '2026-08-22' });
    const html = renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={old} />);
    expect(html).toContain('The last company figures stored for NVDA are from 22 Aug 2026, too old to show.');
    expect(html).not.toContain('126');
    expect(html).not.toContain('could not be read');
  });

  it('never draw a multiple of a loss', async () => {
    const { figures } = await readOn('2026-12-19');
    const shown = (evToEbitda: number) => fundamentalsLines({ ...figures, evToEbitda }).find((line) => line.label === 'EV / EBITDA')?.value;
    expect(shown(-14)).toBe('Not meaningful');
    expect(shown(0)).toBe('Not meaningful');
    expect(shown(14)).toBe('14.0x');
  });
});
