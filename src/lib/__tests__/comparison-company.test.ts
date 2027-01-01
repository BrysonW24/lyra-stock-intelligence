import { describe, expect, it, vi } from 'vitest';

const kept = vi.hoisted(() => ({ values: vi.fn(), yearly: vi.fn(), database: vi.fn() }));
vi.mock('@/lib/sec/company-value', async (own) => ({ ...(await own<typeof import('@/lib/sec/company-value')>()), readCompanyValues: kept.values }));
vi.mock('@/lib/sec/read', () => ({ keptYearly: kept.yearly }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: kept.database }));
import { comparedCompanies, readComparedCompanies } from '@/lib/comparison-company';
import type { CompanyValueRow } from '@/lib/sec/company-value';
import type { CompanyReading } from '@/lib/sec/read';

const NOW = new Date('2026-12-31T06:00:00Z');
const ACCESSION = '0000000000-26-000001';

/** Made-up figures: a $50 price on $2 of profit a share. */
const filed = (symbol: string, change: Partial<CompanyValueRow> = {}): CompanyValueRow => ({
  symbol, read_at: '2026-12-28T20:00:00Z', price_at_read: 50, profit_usd: 200, profit_from: '2025-10-01', profit_to: '2026-09-30',
  no_profit_reason: null, diluted_shares: 100, cover_shares: null, cover_on: null, no_value_reason: null, ...change,
});
const reading = (change: Partial<CompanyReading> = {}): CompanyReading => ({
  readAt: '2026-12-30T20:00:00Z',
  figures: {
    periodEnd: '2026-09-30', filed: '2026-11-01', form: '10-K', revenueGrowth: 12, operatingMargin: 24, grossMargin: null,
    marginFiling: { accession: ACCESSION, periodEnd: '2026-09-30', filed: '2026-11-01', operating: 24 },
  } as CompanyReading['figures'],
  ...change,
});
const at = (symbol: string, close = 50, sample = false) => ({ symbol, close, sample });

describe('the company figures on Compare', () => {
  it('gives P/E, sales growth and operating margin with the day the year ends and the report they are from', () => {
    expect(comparedCompanies([at('AAA')], { AAA: filed('AAA') }, { AAA: reading() }, NOW)).toEqual({
      AAA: { priceToProfit: 25, loss: false, salesGrowth: 12, operatingMargin: 24, yearTo: '2026-09-30', report: { form: '10-K', filed: '2026-11-01' } },
    });
  });

  it('says a loss is a loss, and gives no figure for it', () => {
    const { AAA } = comparedCompanies([at('AAA')], { AAA: filed('AAA', { profit_usd: -10 }) }, {}, NOW);
    expect(AAA).toEqual({ priceToProfit: null, loss: true, salesGrowth: null, operatingMargin: null, yearTo: null, report: null });
  });

  it('finds a share class SEC writes with a dash', () => {
    expect(comparedCompanies([at('BRK.B')], {}, { 'BRK-B': reading() }, NOW)['BRK.B']?.salesGrowth).toBe(12);
  });

  it('tells a read that failed from one that kept nothing, and still gives the P/E', async () => {
    kept.database.mockResolvedValue({});
    kept.values.mockResolvedValue({ AAA: filed('AAA') });
    kept.yearly.mockRejectedValueOnce(new Error('store down'));
    const failed = await readComparedCompanies([at('AAA')], NOW);
    expect(failed.unread).toBe('Sales growth and margin');
    expect(failed.companies.AAA?.priceToProfit).toBe(25);
    kept.yearly.mockResolvedValueOnce({ own: null, all: {} });
    expect((await readComparedCompanies([at('AAA')], NOW)).unread).toBeNull();
    kept.values.mockResolvedValue({});
    kept.yearly.mockResolvedValueOnce({ own: null, all: {} });
    expect((await readComparedCompanies([at('AAA')], NOW)).unread).toBe('P/E');
    kept.yearly.mockRejectedValueOnce(new Error('store down'));
    expect((await readComparedCompanies([at('AAA')], NOW)).unread).toBe('P/E, sales growth and margin');
  });

  it('does not say the P/E did not load where there is no database to read it from', async () => {
    kept.database.mockResolvedValue(null);
    kept.values.mockResolvedValue({});
    kept.yearly.mockResolvedValueOnce({ own: null, all: {} });
    expect(await readComparedCompanies([at('AAA')], NOW)).toEqual({ companies: {}, unread: null });
  });

  it('has no entry for a made-up row, a name with nothing kept, or one SEC does not tie to one company', () => {
    const values = { DEMO: filed('DEMO') };
    expect(comparedCompanies([at('DEMO', 50, true), at('NONE'), at('CBA.AX'), at('TWO')], values, { DEMO: reading(), TWO: reading({ unclear: true }) }, NOW)).toEqual({});
  });
});
