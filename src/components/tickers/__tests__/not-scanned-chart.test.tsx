// @vitest-environment jsdom
/** A name Lyra does not score still has its daily closes: its Watchlist row draws them, so its own page does too. Figures are made up. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TickerNotScanned } from '@/components/TickerNotScanned';
import { NotScannedChart } from '../NotScannedChart';

const closes = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/market/daily-closes', () => ({ readDailyCloses: closes }));
vi.mock('@/lib/use-split-history', () => ({ useSplitHistory: () => () => ({ splits: [] }) }));

/** Every day of two years to 31 Dec 2026, rising a cent a day. */
const dates = Array.from({ length: 730 }, (_, at) => new Date(Date.UTC(2025, 0, 1 + at)).toISOString().slice(0, 10));
const read = { dates, closes: dates.map((_, at) => 50 + at / 100), lastDayFinished: true };

beforeEach(() => { closes.mockReset(); window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(cleanup);

const priceRead = { valid: true, name: 'Example Mining', price: 57.29, currency: 'AUD', sessionDate: '2026-12-31', source: 'Yahoo Finance' };

describe('the chart on the page of a name Lyra does not score', () => {
  it('draws a month of its closes in its own currency, with the reader\'s level named', async () => {
    closes.mockResolvedValue(read);
    render(await NotScannedChart({ symbol: 'EXM.AX', currency: 'AUD', accountLevel: 57.1 }));
    const chart = screen.getByTestId('ticker-lead-chart');
    // A month to 31 December is measured from 30 November, as on every screen.
    expect(within(chart).getByRole('img', { name: /^EXM\.AX daily closes over a month, from A\$56\.98 to A\$57\.29, with your level A\$57\.10/ })).toBeTruthy();
    expect(within(chart).getAllByRole('radio').map((choice) => choice.textContent)).toEqual(['1M', '3M', '1Y']);
  });

  it('draws the level kept in this browser where there is no account, and never on an account\'s page', async () => {
    closes.mockResolvedValue(read);
    window.localStorage.setItem('lyra.watchlist.items', JSON.stringify([{ symbol: 'EXM.AX', targetBuyPrice: 57.1, levelSetAt: '2026-12-01' }]));
    render(await NotScannedChart({ symbol: 'EXM.AX', currency: 'AUD', solo: true }));
    expect(screen.getByRole('img', { name: /^EXM\.AX daily closes over a month.*with your level A\$57\.10/ })).toBeTruthy();
    cleanup();
    render(await NotScannedChart({ symbol: 'EXM.AX', currency: 'AUD' }));
    expect(screen.getByRole('img', { name: /^EXM\.AX daily closes over a month/ }).getAttribute('aria-label')).not.toContain('your level');
  });

  it('draws nothing when the closes did not come back, or their currency is not a plain code', async () => {
    closes.mockResolvedValue(null);
    expect(await NotScannedChart({ symbol: 'NIL.AX', currency: 'AUD' })).toBeNull();
    closes.mockResolvedValue(read);
    expect(await NotScannedChart({ symbol: 'EXM.L', currency: 'GBp' })).toBeNull();
  });

  it('sits in the price card, with How it is doing after it, and the page no longer says there is no chart', () => {
    const { container } = render(<TickerNotScanned symbol="EXM.AX" examples={[]} priceRead={priceRead} chart={<p>The chart</p>} doing={<p>How it is doing</p>} />);
    expect(within(screen.getByTestId('ticker-price')).getByText('The chart')).toBeTruthy();
    const text = container.textContent!;
    expect(text.indexOf('The chart')).toBeLessThan(text.indexOf('How it is doing'));
    expect(text).toContain('Lyra has no score or RSI for this listing.');
    expect(text).not.toMatch(/no score, RSI or chart/);
  });

  it('draws neither with no price to put them under', () => {
    const { container } = render(<TickerNotScanned symbol="ZZZZ" examples={[]} priceRead={{ valid: false }} chart={<p>The chart</p>} doing={<p>How it is doing</p>} />);
    expect(container.textContent).not.toMatch(/The chart|How it is doing/);
  });
});
