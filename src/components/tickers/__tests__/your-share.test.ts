import { describe, expect, it } from 'vitest';
import { yourShare } from '../your-share';
import { demoDashboardData } from '@/lib/demo-data';
import { withPortfolioWeights, type FxRates } from '@/lib/portfolio-totals';
import type { PortfolioHolding } from '@/types/scanner';

const lot = (symbol: string, currency: string, marketValue: number, extra: Partial<PortfolioHolding> = {}): PortfolioHolding =>
  ({ ...demoDashboardData.portfolio[0]!, id: `${symbol}-${marketValue}`, symbol, currency, quantity: 10, marketValue, portfolioWeight: 0, currencyWeight: undefined, splitCheck: undefined, splitUnclear: undefined, retired: undefined, ...extra });
/** One Australian dollar is 0.50 US. */
const FX: FxRates = { asOf: '24 Dec', usdPer: { AUD: 0.5 } };

describe("a holding's share, by Portfolio's own shares", () => {
  it('adds a name\'s lots together, and is null for a name that is not held', () => {
    const book = withPortfolioWeights([lot('NVDA', 'USD', 100), lot('NVDA', 'USD', 100), lot('AMD', 'USD', 800)]);
    expect(yourShare(book, 'nvda', null)).toEqual({ pct: 20, of: null });
    expect(yourShare(book, 'MSFT', null)).toBeNull();
  });

  it('is of one currency only when no rate joins the two', () => {
    const book = withPortfolioWeights([lot('NVDA', 'USD', 100), lot('AMD', 'USD', 300), lot('BHP.AX', 'AUD', 800)]);
    expect(yourShare(book, 'NVDA', null)).toEqual({ pct: 25, of: 'USD' });
  });

  it('is unknown, and never nought, while a split on it is unread', () => {
    const book = withPortfolioWeights([lot('NVDA', 'USD', 100, { splitCheck: 'pending' }), lot('AMD', 'USD', 300)]);
    expect(yourShare(book, 'NVDA', null)).toBe('unknown');
  });

  it('is of everything held when there is a rate', () => {
    const book = withPortfolioWeights([lot('NVDA', 'USD', 100), lot('AMD', 'USD', 300), lot('BHP.AX', 'AUD', 800)]);
    const share = yourShare(book, 'NVDA', FX);
    expect(share).toMatchObject({ of: null });
    expect((share as { pct: number }).pct).toBeCloseTo(12.5);
  });
});
