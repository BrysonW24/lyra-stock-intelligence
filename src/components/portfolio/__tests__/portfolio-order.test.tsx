// @vitest-environment jsdom
/**
 * The order of Portfolio's cards (v4-08; the founder's yes to the recommendations, 31 Dec 2026).
 * What needs a look and what moved the day are asked daily, so they sit straight under the total and the chart
 * against the index. The deep dives (how far it could fall, what moves together, the holdings by size) are opened
 * now and then, so they sit under the holdings. Each card is a marker here: what a card draws is its own test's.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { holdingsMap } from '@/lib/portfolio-map';
import { withPortfolioWeights } from '@/lib/portfolio-totals';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/components/portfolio/AddHoldingForm', () => ({ AddHoldingForm: () => null }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));
vi.mock('@/components/portfolio/AgainstIndexCard', async (real) => ({ ...(await real<object>()), AgainstIndexCard: () => <div data-place="index" /> }));
vi.mock('@/components/portfolio/NeedsALookCard', async (real) => ({ ...(await real<object>()), NeedsALookCard: () => <div data-place="needs a look" /> }));
vi.mock('@/components/portfolio/DayStepsCard', async (real) => ({ ...(await real<object>()), DayStepsCard: () => <div data-place="what moved" /> }));
vi.mock('@/components/portfolio/HoldingTilesCard', async (real) => ({ ...(await real<object>()), HoldingTilesCard: () => <div data-place="small charts" /> }));
vi.mock('@/components/portfolio/DividendsComingCard', async (real) => ({ ...(await real<object>()), DividendsComingCard: () => <div data-place="dividends coming" /> }));
vi.mock('@/components/portfolio/FallCards', async (real) => ({ ...(await real<object>()), FallCards: () => <div data-place="how far it could fall" /> }));
vi.mock('@/components/portfolio/TogetherCards', async (real) => ({ ...(await real<object>()), TogetherCards: () => <div data-place="what moves together" /> }));
vi.mock('@/components/portfolio/HoldingsMapCard', async (real) => ({ ...(await real<object>()), HoldingsMapCard: () => <div data-place="by size" /> }));
vi.mock('@/components/portfolio/CompanyHealthCard', async (real) => ({ ...(await real<object>()), CompanyHealthCard: () => <div data-place="company health" /> }));

beforeEach(() => {
  installMemoryStorage();
});
afterEach(cleanup);

const holding: PortfolioHolding = {
  symbol: 'NVDA', quantity: 10, averagePrice: 100, currentPrice: 120, marketValue: 1200, unrealisedPnl: 200,
  unrealisedPnlPercent: 20, portfolioWeight: 100, signalScore: 50, scoreDelta: 0, signalStatus: 'no_signal',
  actionState: 'hold', suggestedAction: 'Hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD', purchaseDate: '2026-01-15',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
};
const data = { generatedFrom: 'supabase', mode: 'supabase', portfolio: [holding], signals: [], latestRun: { timeframe: '1h' } } as unknown as DashboardData;

/** Every place on the page, top to bottom. */
const places = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[aria-label="Portfolio total"], [data-place], [data-holdings-list], [aria-label="Look closer"]')].map((part) =>
    part.dataset.place ?? (part.hasAttribute('data-holdings-list') ? 'the holdings' : part.getAttribute('aria-label')));

describe("the order of Portfolio's cards", () => {
  it('puts what needs a look and what moved under the chart against the index, and the deep dives under the holdings', () => {
    const { container } = render(<PortfolioView data={data} firstView showDividends inTheNews={<div data-place="in the news" />} />);
    expect(places(container)).toEqual([
      'Portfolio total',
      'index',
      'needs a look',
      'what moved',
      'in the news',
      'small charts',
      'dividends coming',
      'the holdings',
      'how far it could fall',
      'what moves together',
      'by size',
      'company health',
      'Look closer',
    ]);
  });

  it('draws each card once', () => {
    const { container } = render(<PortfolioView data={data} firstView showDividends inTheNews={<div data-place="in the news" />} />);
    const drawn = places(container);
    expect(new Set(drawn).size).toBe(drawn.length);
  });
});

describe('the holdings by size, now under the holdings', () => {
  it('says the names it has no row for are in the holdings above', async () => {
    const { HoldingsMapCard } = await vi.importActual<typeof import('@/components/portfolio/HoldingsMapCard')>('@/components/portfolio/HoldingsMapCard');
    const held = (symbol: string, marketValue: number) => ({ symbol, quantity: 1, averagePrice: 1, currentPrice: 10, marketValue, currency: 'AUD' }) as PortfolioHolding;
    const holdings = withPortfolioWeights(['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'].map((symbol, at) => held(`${symbol}.AX`, 800 - at * 100)));
    const draw = (sample: boolean) => render(
      <HoldingsMapCard
        sample={sample}
        holdings={holdings}
        read={holdingsMap({ holdings, currencies: ['AUD'], into: (amount) => amount, moveOf: () => 0.8 })}
        day="Wed 23 Dec"
        whenOf={() => 'on Wednesday'}
        hrefOf={(one) => `/tickers/${one.symbol}`}
        onRest={() => {}}
        source="Prices: Yahoo Finance, Wed close"
      />,
    );
    draw(false);
    expect(screen.getByText('2 more in your holdings above')).toBeTruthy();
    expect(screen.queryByText(/holdings below/)).toBeNull();
    cleanup();
    draw(true);
    expect(screen.getByText('2 more in the sample above')).toBeTruthy();
  });
});
