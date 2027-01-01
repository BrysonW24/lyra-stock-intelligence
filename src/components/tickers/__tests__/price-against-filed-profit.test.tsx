// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanyValueRow } from '@/lib/sec/company-value';

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
import { FiledProfitLines, industryLines } from '../PriceAgainstFiledProfit';

afterEach(cleanup);

/** Made-up: 100m shares and US$250m of profit, so US$50.00 a share is 20 times it. */
const ROW: CompanyValueRow = {
  symbol: 'XYZ', read_at: '2026-12-28T20:00:00Z', price_at_read: 48, profit_usd: '250000000', profit_from: '2025-10-01', profit_to: '2026-09-30',
  no_profit_reason: null, diluted_shares: '100000000', cover_shares: null, cover_on: null, no_value_reason: null,
};
const NOW = new Date('2026-12-31T06:00:00Z');
const draw = (row: CompanyValueRow | undefined, supplier: string | null = 'Finnhub', price = 50) =>
  render(<FiledProfitLines symbol="XYZ" price={price} priceDay="2026-12-30" supplier={supplier} row={row} now={NOW} />);
const said = () => screen.getByTestId('price-against-filed-profit').textContent ?? '';

describe("Lyra's own P/E, with what makes it", () => {
  it('gives the price, its day, the shares, the profit and the year behind the figure', () => {
    draw(ROW);
    expect(said()).toContain('By its own SEC filings, the price is 20.0 times a year of profit.');
    expect(said()).toContain('That is US$50.00 a share on Wed 30 Dec, times 100m shares, divided by US$250m of profit.');
    expect(said()).toContain('The profit is for 1 Oct 2025 to 30 Sep 2026.');
  });

  it("links the company's reports, with the day Lyra read them in Sydney", () => {
    draw(ROW);
    const link = screen.getByRole('link', { name: 'Its reports at SEC, opens in a new tab' });
    expect(link.getAttribute('href')).toContain('CIK=XYZ&type=10-');
    expect(said()).toContain('read Tue 29 Dec');
  });

  it('prints figures close enough that the sum on them lands within about 1% of the printed answer', () => {
    // 14.68bn shares at US$50.00 on US$10.44bn is 70.3; on "15bn" and "US$10bn" a reader would get 75.
    draw({ ...ROW, diluted_shares: '14680000000', profit_usd: '10440000000' });
    expect(said()).toContain('the price is 70.3 times');
    expect(said()).toContain('times 14.7bn shares, divided by US$10.4bn of profit.');
    cleanup();
    draw({ ...ROW, diluted_shares: '1044000000', profit_usd: '999600000' });
    expect(said()).toContain('times 1.04bn shares, divided by US$1bn of profit.');
  });

  it.each(['not_with_sec', 'unclear_company'])('links no reports when SEC has no one company for the name: %s', (reason) => {
    draw({ ...ROW, profit_usd: null, profit_from: null, profit_to: null, no_profit_reason: reason });
    expect(said()).toContain('Lyra has no P/E of its own from the SEC filings.');
    expect(screen.queryByRole('link')).toBeNull();
    expect(said()).not.toContain('Its reports');
  });

  it('opens every form for a company that reports from abroad, whose reports are not 10-K or 10-Q', () => {
    draw({ ...ROW, profit_usd: null, profit_from: null, profit_to: null, no_profit_reason: 'foreign_accounts' });
    const href = screen.getByRole('link', { name: 'Its reports at SEC, opens in a new tab' }).getAttribute('href');
    expect(href).toContain('CIK=XYZ');
    expect(href).not.toContain('type=');
  });

  it("says why it can differ from the supplier's, only when the supplier's is printed", () => {
    draw(ROW);
    expect(said()).toContain('The P/E above is from Finnhub, which gives no price day or profit period, so the two can differ.');
    cleanup();
    draw(ROW, null);
    expect(said()).not.toContain('The P/E above');
  });

  it('says why there is no figure, and never prints one for a loss', () => {
    draw({ ...ROW, profit_usd: -5_000_000 });
    expect(said()).toContain('Lyra has no P/E of its own from the SEC filings.');
    expect(said()).toContain('No profit.');
    expect(said()).not.toContain('times a year');
  });

  it('gives no figure when a share split may have come since the filings were read', () => {
    draw(ROW, 'Finnhub', 10);
    expect(said()).toContain('Price moved too far since the filings were read');
  });

  it('sets it beside the middle of its industry, with who is left out and why', () => {
    const industry = { industry: 'Services-Prepackaged Software', others: 8, leftOut: { loss: 2, old: 1, missing: 1 }, spread: { middle: 27, low: 19, high: 39 }, pricesOn: { from: '2026-12-29', to: '2026-12-30' } };
    render(<FiledProfitLines symbol="XYZ" price={50} priceDay={null} supplier={null} row={ROW} industry={industry} now={NOW} />);
    expect(said()).toContain('The middle of 8 others in prepackaged software is 27.0 times.');
    expect(said()).toContain('Prices compared are from Tue 29 Dec to Wed 30 Dec.');
    expect(industryLines({ ...industry, pricesOn: null }).facts[0]).toBe('The day of some of the prices compared is not known.');
    expect(said()).toContain('4 more are left out: 2 made no profit, 1 has only an old report and 1 has no figure.');
    expect(industryLines({ ...industry, leftOut: { loss: 0, old: 0, missing: 1 } }).facts[1]).toBe('1 more is left out: 1 has no figure.');
    expect(industryLines({ ...industry, leftOut: { loss: 0, old: 0, missing: 0 } }).facts).toEqual(['Prices compared are from Tue 29 Dec to Wed 30 Dec.']);
  });

  it('says there are too few to compare, that they did not load, or nothing when SEC gives no industry', () => {
    expect(industryLines({ industry: 'Semiconductors', others: 3, leftOut: { loss: 1, old: 0, missing: 0 }, spread: null, pricesOn: null }).lines).toEqual(['Too few others in semiconductors have a figure to compare it with: 3, and Lyra needs five.']);
    expect(industryLines('failed').lines).toEqual(['The other companies in its industry did not load.']);
    expect(industryLines('none')).toEqual({ lines: [], facts: [] });
  });

  it('draws nothing before the filings are read, or without a price', () => {
    draw(undefined);
    draw(ROW, 'Finnhub', 0);
    expect(screen.queryByTestId('price-against-filed-profit')).toBeNull();
  });
});
