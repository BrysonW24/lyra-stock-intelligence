// @vitest-environment jsdom
/**
 * Home's total says whose prices it is worked out on, and their close. With no chart to say it (no US shares, or the
 * sample) it is a line over the total's row; with a chart it is with the chart's own facts, one tap down.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioAgainstIndex } from '@/components/simple/PortfolioAgainstIndex';
import { SimpleBook } from '@/components/simple/SimpleBook';
import { demoDashboardData } from '@/lib/demo-data';
import { colourNote, goalColour } from '@/lib/goal-colour';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';

vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(async () => null) }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/client', async (original) => ({ ...(await original<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true }));

// Saturday 19 December 2026, midday in Sydney: New York shut on Friday a few hours before.
const NOW = new Date('2026-12-19T01:00:00Z');
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const held = (symbol: string, currency: string, over: Partial<PortfolioHolding> = {}): PortfolioHolding =>
  ({ ...demoDashboardData.portfolio[0]!, id: symbol, symbol, currency, quantity: 10, currentPrice: 40, marketValue: 400, scanned: false, dayChangePct: 1, priceBarDay: '2026-12-18', priceFinal: true, ...over });
const data = (portfolio: PortfolioHolding[], over: Partial<DashboardData> = {}): DashboardData =>
  ({ ...demoDashboardData, mode: 'supabase', generatedFrom: 'supabase', signals: [], cashAvailable: 0, baseCurrency: 'AUD', fx: null, portfolio, ...over });
const line = (container: HTMLElement) => container.querySelector('[data-total-source]');

describe("where Home's total is from", () => {
  it('is said on the view when there is no chart, with the close', () => {
    const { container } = render(<SimpleBook data={data([held('BHP.AX', 'AUD')])} />);
    expect(line(container)?.textContent).toBe("Share prices: Yahoo Finance, Friday's close.");
    expect(line(container)?.closest('details')).toBeNull();
  });

  it('names every source, and each exchange once when their closes are from different days', () => {
    const rows = [held('BHP.AX', 'AUD', { priceBarDay: '2026-12-17', priceSource: 'EODHD' }), held('NVDA', 'USD')];
    const { container } = render(<SimpleBook sample data={data(rows, { fx: { asOf: '18 Dec', usdPer: { AUD: 0.5 } } })} />);
    expect(line(container)?.textContent).toBe("Share prices: Yahoo Finance and EODHD, ASX Thursday's close, US Friday's close.");
  });

  it('says so when a price came with no day, and never names one', () => {
    const { container } = render(<SimpleBook data={data([held('BHP.AX', 'AUD', { priceBarDay: undefined, priceAsOf: null })])} />);
    expect(line(container)?.textContent).toBe('Share prices: Yahoo Finance, the day was not read for every price.');
  });

  it('keeps its room before the prices are read, on the server', async () => {
    const { renderToString } = await import('react-dom/server');
    expect(renderToString(<SimpleBook data={data([held('BHP.AX', 'AUD')])} />)).toContain('data-total-source');
  });

  it('does not name the source of a holding left out of the total', () => {
    const rows = [held('BHP.AX', 'AUD'), held('NVDA', 'USD', { priceBarDay: '2026-12-16', priceSource: 'EODHD · ASX' })];
    const { container } = render(<SimpleBook data={data(rows, { fx: null })} />);
    expect(container.textContent).toContain('1 of 2');
    expect(container.textContent).toContain("Share prices: Yahoo Finance, Friday's close.");
    expect(container.textContent).not.toContain('EODHD');
  });

  it('does not call a day still trading a close', () => {
    vi.setSystemTime(new Date('2027-07-01T01:00:00Z'));
    const days = Array.from({ length: 201 }, (_, i) => i);
    const dates = days.map((i) => new Date(Date.UTC(2027, 6, 1) - (200 - i) * 86_400_000).toISOString().slice(0, 10));
    const holding = held('BHP.AX', 'AUD', { purchaseDate: '2026-12-20', averagePrice: 100 });
    const note = colourNote(goalColour([holding], { 'BHP.AX': { dates, closes: days.map((i) => 100 * 0.996 ** i), lastDayFinished: false } }, () => 1, '2027-07-01'));
    expect(note?.meaning?.lines.at(-1)).toBe('Prices: Yahoo Finance, session open.');
  });

  it('claims no source for the demo figures', () => {
    const { container } = render(<SimpleBook data={data([held('BHP.AX', 'AUD', { scanned: true })], { mode: 'demo', generatedFrom: 'demo' })} />);
    expect(line(container)?.textContent).toBe('Share prices: sample figures.');
  });

  it('keeps its room while the prices are read, so nothing under it moves', () => {
    const { container } = render(<PortfolioAgainstIndex head={null} total={null} source="room" holdings={null} inUsDollars={false} account={false} />);
    expect(line(container)?.textContent?.trim()).toBe('');
    expect(line(container)?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is with the chart’s facts when there is a chart, and not said twice', async () => {
    const { container } = render(<SimpleBook data={data([held('NVDA', 'USD')], { baseCurrency: 'USD' })} />);
    const said = await screen.findByText(/Share prices: Yahoo Finance, Friday's close\./);
    expect(said.closest('details')).not.toBeNull();
    expect(line(container)).toBeNull();
  });
});
