// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(async () => null), forgetPortfolioFrame: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));
vi.mock('@/components/portfolio/DividendsPanel', () => ({ DividendsPanel: () => null, useHoldingActions: () => null }));

const holding = (symbol: string, currency: string, value: number) => ({
  id: symbol, symbol, currency, quantity: 10, averagePrice: 10,
  currentPrice: value / 10, marketValue: value, unrealisedPnl: value - 100,
  unrealisedPnlPercent: value - 100, portfolioWeight: Number.NaN,
  signalScore: 50, scoreDelta: 0, signalStatus: 'no_signal', actionState: 'hold',
  suggestedAction: 'Hold', rsi: 50, macdState: 'flat', riskState: 'neutral',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
}) as unknown as PortfolioHolding;
const data = (portfolio: PortfolioHolding[], fx: DashboardData['fx']) => ({
  generatedFrom: 'supabase', mode: 'supabase', portfolio, fx, baseCurrency: 'AUD',
  signals: [], latestRun: { timeframe: '1h' },
}) as unknown as DashboardData;
const total = () => screen.getByRole('region', { name: 'Portfolio total' }).textContent ?? '';

beforeEach(() => { installMemoryStorage(); vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network blocked in portfolio recovery test'); })); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('recovers from no valid FX without ever presenting USD as AUD', () => {
  const book = [holding('CBA.AX', 'AUD', 505), holding('NVDA', 'USD', 300)];
  const { rerender } = render(<PortfolioView data={data(book, null)} firstView />);
  expect(total()).toContain('Worth, AUD');
  expect(total()).toContain('Worth, USD');
  expect(total()).not.toContain('A$805');
  rerender(<PortfolioView data={data(book, { asOf: '23 Dec', usdPer: { AUD: 0.5 } })} firstView />);
  expect(total()).toContain('A$1,105');
  expect(total()).toContain('23 Dec');
  expect(total()).not.toContain('Totals are separate');
});

it('recovers a missing price without changing saved cost into a false loss', () => {
  const unpriced = { ...holding('CBA.AX', 'AUD', 505), currentPrice: Number.NaN,
    marketValue: Number.NaN, unrealisedPnl: Number.NaN } as PortfolioHolding;
  const { rerender } = render(<PortfolioView key="before-price-read" data={data([unpriced], null)} firstView />);
  expect(total()).not.toContain('A$0 gain');
  expect(document.body.textContent).toContain('left out of value, cost and P/L');
  // A completed server read supplies a new page payload; remount the book initialized from that payload.
  rerender(<PortfolioView key="after-price-read" data={data([holding('CBA.AX', 'AUD', 505)], null)} firstView />);
  expect(total()).toContain('A$505');
  expect(document.body.textContent).not.toContain('left out of value, cost and P/L');
});
