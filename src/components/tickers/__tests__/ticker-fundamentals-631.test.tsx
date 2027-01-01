/**
 * Row 631: the fundamentals worker writes 99 snapshots a night and no screen read them. The ticker page now shows
 * the newest one, with its source and date, and says plainly when there is none.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ result: { data: [] as unknown[] | null, error: null as unknown }, client: true, symbol: '' }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () =>
    query.client
      ? {
          from: () => ({
            select: () => ({
              eq: (_column: string, value: string) => {
                query.symbol = value;
                return { order: () => ({ limit: async () => query.result }) };
              },
            }),
          }),
        }
      : null,
}));

import { getTickerFundamentals, mapFundamentalsRow, type FundamentalsRow } from '@/lib/fundamentals-live';
import { FundamentalsPanel, fundamentalsLines } from '@/components/tickers/TickerFundamentals';

const ROW: FundamentalsRow = {
  symbol: 'nvda',
  snapshot_date: '2026-12-10',
  revenue_growth_yoy: 126,
  gross_margin: '71.2',
  operating_margin: 54.1,
  eps_growth: null,
  pe: 52.3,
  forward_pe: null,
  price_to_sales: '28.4',
  ev_to_ebitda: null,
  source_name: 'Finnhub company profile and metrics, market value in USD, country US',
  source_url: 'https://finnhub.io/docs/api/company-basic-financials',
  read_at: '2026-12-10T22:20:00Z',
};

describe('mapFundamentalsRow', () => {
  it('reads PostgREST numeric strings and keeps the source', () => {
    const f = mapFundamentalsRow(ROW)!;
    expect(f.symbol).toBe('NVDA');
    expect(f.grossMarginPct).toBe(71.2);
    expect(f.epsGrowthPct).toBeNull();
    expect(f.source).toEqual({ name: 'Finnhub company profile and metrics', url: 'https://finnhub.io/docs/api/company-basic-financials', readAt: '2026-12-10T22:20:00Z' });
  });

  it('a row with no figures is not a snapshot', () => {
    expect(mapFundamentalsRow({ symbol: 'X', snapshot_date: '2026-12-10', pe: 'abc' })).toBeNull();
  });

  it('drops a link that is not https', () => {
    expect(mapFundamentalsRow({ ...ROW, source_url: 'javascript:alert(1)' })!.source?.url).toBeNull();
  });
});

describe('fundamentalsLines', () => {
  it('does not infer a loss from a zero ratio', () => {
    const lines = fundamentalsLines(mapFundamentalsRow({ ...ROW, pe: 0, forward_pe: 0 })!);
    expect(lines.filter((line) => line.label.includes('P/E')).map((line) => line.value)).toEqual(['Not meaningful', 'Not meaningful']);
  });

  it('withholds nonpositive sales multiples without rounding tiny positives to zero', () => {
    const display = (price_to_sales: number | string | null) =>
      fundamentalsLines(mapFundamentalsRow({ ...ROW, price_to_sales })!)
        .find((line) => line.label === 'Price / sales')?.value;
    expect(display(null)).toBeUndefined();
    expect(display(0)).toBe('Not meaningful');
    expect(display(-1)).toBe('Not meaningful');
    expect(display(0.004)).toBe('0.0040x');
    expect(display('28.4')).toBe('28.4x');
  });

  it('leaves blanks out and calls a loss-making P/E not meaningful', () => {
    const f = mapFundamentalsRow({ ...ROW, pe: -12 })!;
    const lines = fundamentalsLines(f);
    expect(lines.map((line) => line.label)).toEqual(['Revenue growth', 'Gross margin', 'Operating margin', 'P/E', 'Price / sales']);
    expect(lines.find((line) => line.label === 'P/E')?.value).toBe('Not meaningful (loss)');
    expect(lines.find((line) => line.label === 'Revenue growth')?.value).toBe('+126.0%');
    for (const line of lines) expect(line.hint.length).toBeGreaterThan(10);
  });
});

describe('a growth figure from the supplier', () => {
  const growth = (row: FundamentalsRow) => fundamentalsLines(mapFundamentalsRow(row)!).filter((line) => line.label.endsWith('growth'));

  it('says whose it is, that no filing is named, and the time it covers', () => {
    expect(growth({ ...ROW, eps_growth: 31 }).map((line) => [line.value, line.hint])).toEqual([
      ['+126.0%', "Finnhub's figure, with no filing or end date: sales over 12 months against the 12 before."],
      ['+31.0%', "Finnhub's figure, with no filing or end date: earnings per share over 12 months against the 12 before."],
    ]);
  });

  it('is still called a supplier\'s when the row kept no name', () => {
    expect(growth({ ...ROW, source_name: null })[0]?.hint).toMatch(/^A data supplier's figure, with no filing/);
  });
});

describe('FundamentalsPanel', () => {
  it('shows the figures, the source link and the day Lyra stored them', () => {
    const html = renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={{ status: 'ok', fundamentals: mapFundamentalsRow(ROW)! }} />);
    expect(html).toContain('Company figures');
    expect(html).toContain('The stored ratios have no exact price date or reporting period attached.');
    expect(html).toContain('71.2%');
    expect(html).toContain('href="https://finnhub.io/docs/api/company-basic-financials"');
    expect(html).toMatch(/<\/a>, stored Thu 10 Dec/);
    expect(html).not.toMatch(/\bbuy\b|\bsell\b/i);
    expect(html).not.toContain('—');
  });

  it('omits the ratio warning if there is only a margin', () => {
    const fundamentals = mapFundamentalsRow({ symbol: 'NVDA', snapshot_date: ROW.snapshot_date, gross_margin: '51' })!;
    expect(renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={{ status: 'ok', fundamentals }} />)).not.toContain('stored ratios');
  });

  it('says when nothing is stored, and when the read failed', () => {
    expect(renderToStaticMarkup(<FundamentalsPanel symbol="ZZZ" read={{ status: 'none' }} />)).toContain('No company figures are stored for ZZZ yet.');
    expect(renderToStaticMarkup(<FundamentalsPanel symbol="ZZZ" read={{ status: 'unavailable' }} />)).toContain('could not be read just now');
  });

  it('draws nothing on Solo, which stores no company figures', () => {
    expect(renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={{ status: 'no_database' }} />)).toBe('');
  });
});

describe('the size of the company', () => {
  const read = { status: 'ok' as const, fundamentals: mapFundamentalsRow(ROW)! };

  it('never gives the one the supplier stored, whatever its currency', () => {
    const stored = mapFundamentalsRow({ ...ROW, market_cap: '53550' } as FundamentalsRow)!;
    const html = renderToStaticMarkup(<FundamentalsPanel symbol="TSM" read={{ status: 'ok', fundamentals: stored }} />);
    expect(html).not.toMatch(/Market cap<|53\.55|53,550/);
    expect(html).toContain('52.3x');
  });

  it('gives the one from its own SEC share count, in US$, with both days, and keeps the supplier to the rest', () => {
    const size = { figure: { value: 3.2e12, shares: { count: 24.3e9, date: '2026-11-20' }, readAt: '2026-12-10T00:00:00Z' }, priceDay: '2026-12-10' };
    const html = renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={read} size={size} />);
    expect(html).toContain('US$3.2tn');
    expect(html).toContain('Its price on 10 Dec 2026 times the shares it reported to SEC on 20 Nov 2026.');
    expect(html).toContain('Source of the other figures:');
  });

  it('says why when it is not known', () => {
    const html = renderToStaticMarkup(<FundamentalsPanel symbol="NVDA" read={read} size={{ figure: { value: null, reason: 'share_classes' }, priceDay: null }} />);
    expect(html).toContain('Not known');
    expect(html).toContain('More than one kind of share, and the count for this one is not known.');
  });
});

describe('getTickerFundamentals', () => {
  beforeEach(() => {
    query.client = true;
    query.result = { data: [], error: null };
  });

  it('reads the newest row for the upper-case symbol', async () => {
    query.result = { data: [ROW], error: null };
    const read = await getTickerFundamentals('nvda', new Date('2026-12-11T09:00:00Z'));
    expect(query.symbol).toBe('NVDA');
    expect(read.status).toBe('ok');
  });

  it('none, unavailable and no database are told apart', async () => {
    expect((await getTickerFundamentals('X')).status).toBe('none');
    query.result = { data: null, error: { message: 'boom' } };
    expect((await getTickerFundamentals('X')).status).toBe('unavailable');
    query.client = false;
    expect((await getTickerFundamentals('X')).status).toBe('no_database');
  });
});
