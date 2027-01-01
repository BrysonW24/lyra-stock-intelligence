// @vitest-environment jsdom
/**
 * Compare names as explore-comparison-v3.html draws it: the chosen names as rows that lead with price and the
 * day's move, which name did better as one line a name on one chart, the figures side by side, and the score one
 * tap down. Only names in the latest scan can be compared; the lines are their stored daily closes.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComparisonLab } from '@/components/comparison/ComparisonLab';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const requestHoldingCloses = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses }));

/** The reader's own book on this phone, which the page starts from. */
const holds = (...symbols: string[]) =>
  window.localStorage.setItem('lyra.portfolio.holdings', JSON.stringify(symbols.map((symbol) => ({ symbol, quantity: 1, averageBuyPrice: 10 }))));
beforeEach(() => {
  installMemoryStorage();
  holds('AAA', 'BBB', 'CCC');
  requestHoldingCloses.mockReset();
  // The daily prices have not come back, unless a test says what they are.
  requestHoldingCloses.mockReturnValue(new Promise(() => {}));
});
afterEach(cleanup);

const signal = (symbol: string, score: number, rsi: number, extra: Partial<SignalRow> = {}): SignalRow => ({
  ...demoDashboardData.signals[0],
  symbol,
  companyName: `${symbol} Corp`,
  score,
  rsi,
  priceFinal: true,
  sample: false,
  ...extra,
});
const data = {
  ...demoDashboardData,
  tickers: [{ ...demoDashboardData.tickers[0], symbol: 'BBB', industry: 'Networking' }],
  signals: [signal('AAA', 40, 70), signal('BBB', 90, 30), signal('CCC', 60, 50), signal('DDD', 10, 20)],
};

/** Weekdays ending on Wed 23 Dec 2026, oldest first. */
function weekdays(count: number): string[] {
  const days: string[] = [];
  const day = new Date('2026-12-23T12:00:00Z');
  while (days.length < count) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) days.unshift(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return days;
}
/** A hundred sessions that rise by `step` a day from 100. Three months back, Wed 23 Sep, is the 35th of them. */
const rising = (step: number, count = 100) => ({ dates: weekdays(count), closes: Array.from({ length: count }, (_, i) => 100 + i * step) });

/** The table on the page, and the one a tap down. */
const figures = () => screen.getByRole('table', { name: /side by side/ });
const scores = () => screen.getByRole('table', { name: /scores and signals/ });
const heads = (table: HTMLElement) => within(table).getAllByRole('rowheader').map((cell) => cell.textContent);
/** The names across the table, in the order drawn. */
const columns = () => within(figures()).getAllByRole('columnheader').map((cell) => cell.textContent);
const rows = () => within(screen.getByRole('region', { name: 'Chosen names' })).getAllByRole('listitem');
const chosen = () => rows().map((row) => row.textContent);
const overTime = () => screen.getByRole('region', { name: 'Over time' });

describe('Compare names', () => {
  it('starts with the stock a link named, in place of the reader\'s own names, and takes more beside it', () => {
    render(<ComparisonLab data={data} start="DDD" />);
    expect(rows()).toHaveLength(1);
    expect(chosen()[0]).toContain('DDD');
    fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: 'AAA' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add AAA/ }));
    expect(columns()).toEqual(['DDD', 'AAA']);
  });

  it('sets each company\'s P/E, sales growth and margin beside the others, names a loss, and says whose figures they are', () => {
    const company = { priceToProfit: 31.24, loss: false, salesGrowth: 12.5, operatingMargin: 24.04, yearTo: '2026-09-30', report: { form: '10-K', filed: '2026-11-01' } };
    const companies = { AAA: company, BBB: { ...company, priceToProfit: null, loss: true, salesGrowth: -3, operatingMargin: -8, report: { form: '20-F', filed: '2026-12-02' } } };
    const { container } = render(<ComparisonLab data={data} companies={companies} />);
    const cells = (name: string) => {
      const row = within(figures()).getByRole('rowheader', { name: new RegExp(name) }).closest('tr')!;
      return within(row).getAllByRole('cell').map((cell) => cell.textContent);
    };
    // CCC has no figures kept: a dash, never nought.
    expect(cells('P/E')).toEqual(['31.2', 'Loss', '-']);
    expect(cells('Sales growth')).toEqual(['+12.5%', '-3.0%', '-']);
    expect(cells('Operating margin')).toEqual(['24.0%', '-8.0%', '-']);
    expect(container.textContent).toContain('P/E: SEC filings, last four quarters');
    expect(container.textContent).toContain('Sales, margin: SEC, year to 30 Sep 2026');
    // The report each company's own figures are from. CCC has none to name.
    expect(container.textContent).toContain('AAA: 10-K filed 1 Nov 2026');
    expect(container.textContent).toContain('BBB: 20-F filed 2 Dec 2026');
    // The comparison caption names CCC too. Only source lines can attribute a filing.
    const sources = Array.from(container.querySelectorAll('[data-source-line]'), (line) => line.textContent ?? '').join(' ');
    expect(sources).toContain('AAA: 10-K filed 1 Nov 2026');
    expect(sources).toContain('BBB: 20-F filed 2 Dec 2026');
    expect(sources).not.toContain('CCC: ');
    // A loss is not the lowest P/E: it sorts last, with the ones not known.
    fireEvent.click(screen.getByRole('button', { name: 'Sort by P/E' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort by P/E' }));
    expect(columns()).toEqual(['AAA', 'BBB', 'CCC']);
  });

  it('draws a row only when a chosen name has that figure', () => {
    const company = { priceToProfit: 20, loss: false, salesGrowth: null, operatingMargin: null, yearTo: null, report: null };
    render(<ComparisonLab data={data} companies={{ AAA: company }} />);
    expect(heads(figures())).toContain('P/E');
    expect(heads(figures())).not.toContain('Sales growth');
    expect(heads(figures())).not.toContain('Operating margin');
    cleanup();
    render(<ComparisonLab data={data} companies={{ AAA: { ...company, priceToProfit: null, loss: true } }} />);
    expect(heads(figures())).toContain('P/E');
  });

  it('says which figures did not load, asks again on a tap and keeps the names picked', () => {
    refresh.mockReset();
    const { rerender } = render(<ComparisonLab data={data} unread="Sales growth and margin" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove CCC' }));
    const table = screen.getByRole('region', { name: 'Side by side' });
    expect(table.textContent).toContain('Sales growth and margin did not load.');
    fireEvent.click(within(table).getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender(<ComparisonLab data={data} />);
    expect(table.textContent).not.toContain('did not load');
    expect(columns()).toEqual(['AAA', 'BBB']);
  });

  it('does not say it of names that have no such figures: ASX companies', () => {
    holds('CBA.AX', 'BHP.AX');
    render(<ComparisonLab data={{ ...data, signals: [signal('CBA.AX', 40, 70), signal('BHP.AX', 50, 60)] }} unread="Sales growth and margin" />);
    expect(columns()).toEqual(['CBA.AX', 'BHP.AX']);
    expect(screen.queryByText('Sales growth and margin did not load.')).toBeNull();
  });

  it('says so when the companies\' years end on different days, and draws no company row when none has a figure', () => {
    const company = { priceToProfit: null, loss: false, salesGrowth: 12.5, operatingMargin: null, yearTo: '2026-09-30', report: { form: '10-K', filed: '2026-11-01' } };
    const { container, unmount } = render(<ComparisonLab data={data} companies={{ AAA: company, BBB: { ...company, yearTo: '2026-01-31', report: { form: '10-K', filed: '2026-03-15' } } }} />);
    expect(container.textContent).toContain('Sales, margin: SEC, latest full years');
    expect(container.textContent).toContain('AAA: year to 30 Sep 2026, 10-K filed 1 Nov 2026');
    expect(container.textContent).toContain('BBB: year to 31 Jan 2026, 10-K filed 15 Mar 2026');
    expect(container.textContent).not.toContain('P/E: SEC');
    unmount();
    render(<ComparisonLab data={data} companies={{ DDD: company }} />);
    expect(heads(figures())).not.toContain('P/E');
  });

  it('starts with the reader\'s own names when the named stock is not in the scan', () => {
    render(<ComparisonLab data={data} start="ZZZ" />);
    expect(columns()).toEqual(['AAA', 'BBB', 'CCC']);
  });

  it('starts with the reader\'s names in the order of their rows, the price figures on the page and the scores one tap down', () => {
    render(<ComparisonLab data={data} />);
    expect(columns()).toEqual(['AAA', 'BBB', 'CCC']);
    expect(heads(figures())).toEqual(['Move on Tue 2 June', '3 months', 'Above 60-day low', 'Volume vs usual']);
    expect(heads(scores())).toEqual(['Score', 'Change in score', 'Momentum (RSI)', 'Trend (MACD)']);
    // Nothing is sorted until a figure is tapped: a column is its name's row, in the same order.
    expect(document.querySelector('[aria-sort]')).toBeNull();
    // The chosen names keep the reader's order. Each has its company alone: the industry is for the names to add.
    expect(chosen()[1]).toContain('BBB Corp');
    expect(chosen()[1]).not.toContain('Networking');
    expect(document.body.textContent).not.toContain('No history is kept');
  });

  it('keeps the scores one tap down on a phone, and open beside the figures on a laptop', () => {
    render(<ComparisonLab data={data} />);
    const opener = screen.getByRole('button', { name: 'Scores and signals' });
    const under = document.querySelector('[data-scores]')!;
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    // Hidden on a phone until it is opened; from 1280 the style sheet shows it whatever the button says.
    expect(under.className).toContain('hidden xl:block');
    expect(opener.getAttribute('aria-controls')).toBe(under.id);
    fireEvent.click(opener);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(under.className).not.toContain('hidden');
    fireEvent.click(opener);
    expect(under.className).toContain('hidden xl:block');
    // The laptop draws the names and the chart on the left with both tables beside them.
    expect(document.querySelector('[data-compare]')!.className).toContain('xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]');
  });

  it('says whose prices the figures are on, and the close they share or the days they are from', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));
    try {
      const at = (day: string, extra: Partial<SignalRow> = {}) => ({ priceDay: day, lastUpdated: '2026-12-11T21:30:00Z', ...extra });
      const words = (...signals: SignalRow[]) => {
        const lines = [...render(<ComparisonLab data={{ ...data, signals }} />).container.querySelectorAll('[data-source-line]')].map((line) => line.textContent?.replace(/\u00a0/g, ' '));
        cleanup();
        return lines;
      };
      const both = (extra: Partial<SignalRow>) => words(signal('AAA', 40, 70, at('2026-12-11', extra)), signal('BBB', 90, 30, at('2026-12-11', extra)));
      expect(both({ scoredDay: '2026-12-11' })).toEqual(['Prices: Yahoo Finance, to Fri 11 Dec', "Scores: Lyra, Friday's close"]);
      // A score can count to the close before the price: it says its own.
      expect(both({ scoredDay: '2026-12-10' })[1]).toBe("Scores: Lyra, Thursday's close");
      // With no close kept for a score, none is claimed. With no score on the page there is none to credit.
      expect(both({ scoredDay: null })[1]).toBe('Scores: Lyra, not every close was recorded');
      expect(both({ scoredDay: '2026-12-11', score: Number.NaN })).toEqual(['Prices: Yahoo Finance, to Fri 11 Dec']);
      expect(words(signal('AAA', 40, 70, at('2026-12-11')), signal('BBB', 90, 30, at('2026-12-10')))[0]).toBe('Prices: Yahoo Finance, between Thu 10 Dec and Fri 11 Dec');
      expect(words(signal('AAA', 40, 70, at('2026-12-11', { priceFinal: false })), signal('BBB', 90, 30, at('2026-12-11')))[0]).toBe('Prices: Yahoo Finance, from Fri 11 Dec');
      expect(words(signal('AAA', 40, 70, { priceDay: undefined, lastUpdated: '' }), signal('BBB', 90, 30, at('2026-12-11')))[0]).toBe('Prices: Yahoo Finance, with no day on some of them');
      // A sample row's figures are made up, so no price source or day is claimed for them.
      expect(words(signal('AAA', 40, 70, at('2026-12-11', { sample: true })), signal('BBB', 90, 30, at('2026-12-11')))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('a chosen name\'s row', () => {
    // Fri 18 Dec 2026, 11:00am in New York and Sat 19 Dec, 3:00am in Sydney.
    beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-18T16:00:00Z'), toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());
    const led = (a: Partial<SignalRow>, b: Partial<SignalRow> = {}, second = 'BHP.AX') => {
      holds('AAA', second);
      render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 40, 70, { close: 123.45, priceChange1d: -1.25, ...a }), signal(second, 60, 50, { close: 45.1, priceChange1d: 0.8, ...b })] }} />);
      return rows().map((row) => row.querySelector('[data-row-price]')!.textContent);
    };

    it('leads with its price in its own currency and the day\'s move, with the day it is from', () => {
      expect(led({ priceDay: '2026-12-17' }, { priceDay: '2026-12-17' })).toEqual(['US$123.45-1.3% Thu', 'A$45.10+0.8% Thu']);
    });

    it('says today only while that day is still trading', () => {
      expect(led({ priceDay: '2026-12-18', priceFinal: false }, { priceDay: '2026-12-08' }, 'BBB')).toEqual(['US$123.45-1.3% today', 'US$45.10+0.8% Tue 8 Dec']);
      cleanup();
      // Left unfinished by a scan that stopped days ago: still not today.
      expect(led({ priceDay: '2026-12-15', priceFinal: false }, {}, 'BBB')[0]).toBe('US$123.45-1.3% Tue');
    });

    it('prints no move that was not read and no day that is not stored, and "-" for a price that is not one', () => {
      expect(led({ priceChange1d: Number.NaN }, { close: 0, priceDay: null, lastUpdated: '' }, 'BBB')).toEqual(['US$123.45', '-Day not known']);
    });

    it('names the company alone, and keeps its industry for the names you add from', () => {
      holds('AAA', 'CCC');
      render(<ComparisonLab data={data} />);
      expect(rows().map((row) => row.querySelector('[data-row-company]')!.textContent)).toEqual(['AAA Corp', 'CCC Corp']);
      fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: 'BBB' } });
      expect(within(screen.getByRole('region', { name: 'Names to add' })).getByText('BBB Corp · Networking')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Add BBB' }));
      expect(rows()[2]!.querySelector('[data-row-company]')!.textContent).toBe('BBB Corp');
    });

    it('ends in a cross that removes the name, and carries the colour of its line', () => {
      holds('AAA', 'BBB', 'CCC');
      render(<ComparisonLab data={data} />);
      const dots = () => rows().map((row) => row.querySelector('[data-line-dot]')!.className.match(/bg-series-\d/)?.[0]);
      expect(dots()).toEqual(['bg-series-1', 'bg-series-2', 'bg-series-3']);
      expect(within(rows()[0]!).getByRole('button', { name: 'Remove AAA' }).textContent).toBe('');
      fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }));
      // A name keeps its colour while it is chosen, and the next name added takes the one that is free.
      expect(dots()).toEqual(['bg-series-2', 'bg-series-3']);
      fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: 'DDD' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add DDD' }));
      expect(dots()).toEqual(['bg-series-2', 'bg-series-3', 'bg-series-1']);
    });
  });

  describe('which name did better', () => {
    it('draws one line a name, each a percent from the same day, and names the one ahead', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: rising(0.5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Ahead over 3 months')).toBeTruthy());
      // One read of a year of closes, by ticker alone, serves the three periods.
      expect(requestHoldingCloses).toHaveBeenCalledTimes(1);
      expect(requestHoldingCloses).toHaveBeenCalledWith('AAA,BBB,CCC', '1y');
      expect(within(overTime()).getByText('BBB +48.5%')).toBeTruthy();
      // The others follow in the order of their rows.
      expect(within(overTime()).getByText('AAA +15.0% · CCC +27.8%')).toBeTruthy();
      const chart = within(overTime()).getByRole('img');
      expect(chart.getAttribute('aria-label')).toBe('AAA, BBB and CCC over 3 months, each from its close on Wed 23 Sep: AAA +15.0%, BBB +48.5%, CCC +27.8%');
      // A line is a company, so it takes its row's series colour: never green or red.
      expect(['AAA', 'BBB', 'CCC'].map((name) => chart.querySelector(`[data-line="${name}"]`)!.getAttribute('class'))).toEqual(['stroke-series-1', 'stroke-series-2', 'stroke-series-3']);
      expect([...overTime().querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['23 Sep', '9 Nov', '23 Dec']);
      expect(overTime().getAttribute('aria-busy')).toBeNull();
      // The same figures are a row of the table, headed by the period.
      expect(within(within(figures()).getByRole('row', { name: /^3 months/ })).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['+15.0%', '+48.5%', '+27.8%']);
    });

    it('changes the period on the switch without asking for the prices again', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: rising(0.5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Ahead over 3 months')).toBeTruthy());
      expect(within(overTime()).getAllByRole('radio').map((option) => option.textContent)).toEqual(['1M', '3M', '1Y']);
      fireEvent.click(within(overTime()).getByRole('radio', { name: '1M' }));
      expect(within(overTime()).getByText('Ahead over 1 month')).toBeTruthy();
      expect(heads(figures())[1]).toBe('1 month');
      expect([...overTime().querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['23 Nov', '8 Dec', '23 Dec']);
      expect(requestHoldingCloses).toHaveBeenCalledTimes(1);
    });

    it('sorts the names by the period on a tap', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: rising(0.5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Ahead over 3 months')).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'Sort by 3 months' }));
      expect(columns()).toEqual(['BBB', 'CCC', 'AAA']);
      expect(screen.getByRole('rowheader', { name: /^3 months/ }).getAttribute('aria-sort')).toBe('descending');
      // The sort follows the period: the same row, under its new name.
      fireEvent.click(within(overTime()).getByRole('radio', { name: '1M' }));
      expect(screen.getByRole('rowheader', { name: /^1 month/ }).getAttribute('aria-sort')).toBe('descending');
      // The rows above stay in the order chosen.
      expect(chosen().map((row) => row!.slice(0, 3))).toEqual(['AAA', 'BBB', 'CCC']);
    });

    it('says two names are level when their changes print the same, and picks neither', async () => {
      holds('AAA', 'BBB');
      requestHoldingCloses.mockResolvedValue({ AAA: rising(1), BBB: rising(1) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Level over 3 months')).toBeTruthy());
      expect(within(overTime()).getByText('+48.5%')).toBeTruthy();
      expect(within(overTime()).getByText('AAA and BBB')).toBeTruthy();
    });

    it('draws a name with a short record from its first stored day, and says so', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: rising(1, 5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('CCC starts 17 Dec, its first stored day.')).toBeTruthy());
      expect(within(within(figures()).getByRole('row', { name: /^3 months/ })).getAllByRole('cell')[2]!.textContent).toBe('+4.0% from 17 Dec');
      expect(within(overTime()).getByRole('img').getAttribute('aria-label')).toMatch(/each from its close on Wed 23 Sep or its first stored day after it: .*CCC \+4\.0% from 17 Dec$/);
    });

    it('never names a short record ahead, however far it moved', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: rising(50, 5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Ahead over 3 months')).toBeTruthy());
      expect(within(overTime()).getByText('BBB +48.5%')).toBeTruthy();
      expect(within(overTime()).getByText(/^AAA \+15\.0% · CCC \+\d{3}\.\d%$/)).toBeTruthy();
      expect(within(overTime()).getByText('CCC starts 17 Dec, its first stored day.')).toBeTruthy();
    });

    it('names no one ahead when only one name has the whole period', async () => {
      holds('BBB', 'CCC');
      requestHoldingCloses.mockResolvedValue({ BBB: rising(1), CCC: rising(50, 5) });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('Over 3 months')).toBeTruthy());
      expect(within(overTime()).getByText('BBB +48.5%')).toBeTruthy();
      expect(within(overTime()).getByText(/^CCC \+/)).toBeTruthy();
      expect(document.body.textContent).not.toContain('Ahead over');
    });

    it('draws no line for a name with no daily prices, and says so', async () => {
      requestHoldingCloses.mockResolvedValue({ AAA: rising(0.25), BBB: rising(1), CCC: null });
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('CCC has no daily prices, so no line.')).toBeTruthy());
      expect(within(overTime()).getByRole('img').querySelector('[data-line="CCC"]')).toBeNull();
      expect(within(within(figures()).getByRole('row', { name: /^3 months/ })).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['+15.0%', '+48.5%', '-']);
    });

    it('holds the chart\'s room while the prices are read', () => {
      render(<ComparisonLab data={data} />);
      expect(overTime().getAttribute('aria-busy')).toBe('true');
      expect(overTime().querySelector('[data-skeleton]')).not.toBeNull();
      expect(within(overTime()).getByText('Reading the daily prices')).toBeTruthy();
      expect(within(overTime()).queryByRole('img')).toBeNull();
      // The figures from the scan do not wait for the lines.
      expect(columns()).toEqual(['AAA', 'BBB', 'CCC']);
    });

    it('says when the daily prices could not be read, draws no chart and keeps the figures', async () => {
      requestHoldingCloses.mockResolvedValue(null);
      render(<ComparisonLab data={data} />);
      await waitFor(() => expect(within(overTime()).getByText('The daily prices could not be read just now.')).toBeTruthy());
      expect(within(overTime()).getByText('No chart is drawn.')).toBeTruthy();
      expect(within(overTime()).queryByRole('img')).toBeNull();
      expect(within(overTime()).queryByRole('radiogroup')).toBeNull();
      expect(within(within(figures()).getByRole('row', { name: /^3 months/ })).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['-', '-', '-']);
      expect(within(overTime()).getByRole('button', { name: 'Try again' })).toBeTruthy();
      requestHoldingCloses.mockReturnValueOnce(new Promise(() => {}));
      fireEvent.click(within(overTime()).getByRole('button', { name: 'Try again' }));
      expect(requestHoldingCloses).toHaveBeenCalledTimes(2);
      expect(overTime().getAttribute('aria-busy')).toBe('true');
      expect(within(overTime()).getByText('Reading the daily prices')).toBeTruthy();
    });

    it('keeps keyboard focus on the result after retry and on the action after a second failure', async () => {
      requestHoldingCloses.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ AAA: rising(0.25), BBB: rising(1), CCC: rising(0.5) });
      render(<ComparisonLab data={data} />);
      const retry = await within(overTime()).findByRole('button', { name: 'Try again' });
      retry.focus();
      fireEvent.click(retry);
      const again = await within(overTime()).findByRole('button', { name: 'Try again' });
      expect(document.activeElement).toBe(again);
      fireEvent.click(again);
      await waitFor(() => expect(overTime().getAttribute('aria-busy')).toBeNull());
      expect(within(overTime()).queryByRole('button', { name: 'Try again' })).toBeNull();
      expect(document.activeElement).toBe(overTime());
    });

    it('leaves focus alone when the reader moves away during a retry', async () => {
      requestHoldingCloses.mockResolvedValueOnce(null).mockResolvedValueOnce({ AAA: rising(1), BBB: rising(1) });
      render(<ComparisonLab data={data} />);
      const retry = await within(overTime()).findByRole('button', { name: 'Try again' });
      retry.focus();
      fireEvent.click(retry);
      const elsewhere = screen.getAllByRole('button').find((el) => !overTime().contains(el) && !el.hasAttribute('disabled'))!;
      elsewhere.focus();
      await waitFor(() => expect(overTime().getAttribute('aria-busy')).toBeNull());
      expect(document.activeElement).toBe(elsewhere);
    });

    it('draws no real line beside a sample row, and asks for no prices', () => {
      render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 50, 40, { sample: true }), signal('BBB', 50, 45)] }} />);
      expect(screen.queryByRole('region', { name: 'Over time' })).toBeNull();
      expect(requestHoldingCloses).not.toHaveBeenCalled();
      expect(heads(figures())).toEqual(['Last session', 'Above 60-day low', 'Volume vs usual']);
      expect(rows()[0]!.querySelector('[data-mark="sample"]')).not.toBeNull();
      expect(rows()[1]!.querySelector('[data-mark="sample"]')).toBeNull();
      // No line, so no row claims a line's colour.
      expect(document.querySelector('[data-line-dot]')).toBeNull();
    });

    it('asks for one more name before it draws anything', () => {
      holds('DDD', 'ZZZ');
      render(<ComparisonLab data={data} />);
      expect(chosen()).toHaveLength(1);
      expect(screen.getByText('Add one more name to compare.')).toBeTruthy();
      // The portfolio button is right there, so only an empty page is told of it.
      expect(screen.queryByText('Or start from your portfolio.')).toBeNull();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Over time' })).toBeNull();
      expect(requestHoldingCloses).not.toHaveBeenCalled();
    });
  });

  describe('the session a move is from', () => {
    // Fri 18 Dec 2026, 11:00am in New York and Sat 19 Dec, 3:00am in Sydney.
    beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-18T16:00:00Z'), toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());
    const moves = (a: Partial<SignalRow>, b: Partial<SignalRow>) => {
      holds('AAA', 'BBB');
      render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 90, 70, { priceChange1d: 1, ...a }), signal('BBB', 40, 50, { priceChange1d: -2, ...b })] }} />);
      const row = within(figures()).getAllByRole('row')[1]!;
      return [within(row).getByRole('rowheader').textContent, ...within(row).getAllByRole('cell').map((c) => c.textContent)];
    };

    it('names a finished session by its date', () => {
      expect(moves({ priceDay: '2026-12-17' }, { priceDay: '2026-12-17' })).toEqual(['Move on Thu 17 Dec', '+1.0%', '-2.0%']);
    });

    it('says Today only while that day is still trading', () => {
      expect(moves({ priceDay: '2026-12-18', priceFinal: false }, { priceDay: '2026-12-18', priceFinal: false })[0]).toBe('Today');
      cleanup();
      // Left unfinished by a scan that stopped days ago: still not today.
      expect(moves({ priceDay: '2026-12-15', priceFinal: false }, { priceDay: '2026-12-15', priceFinal: false })[0]).toBe('Move on Tue 15 Dec');
    });

    it('gives each figure its own session when they differ', () => {
      expect(moves({ priceDay: '2026-12-18', priceFinal: false }, { priceDay: '2026-12-17' })).toEqual(['Last session', '+1.0% Today', '-2.0% Thu 17 Dec']);
    });

    it('a US and an ASX stock read at one moment, with no stored day, each carry their own exchange\'s day', () => {
      // 8:00pm UTC on Tue 2 June is 4:00pm that Tuesday in New York and 6:00am on Wednesday in Sydney.
      const read = { priceDay: null, lastUpdated: '2026-06-02T20:00:00Z' };
      holds('AAA', 'BHP.AX');
      render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 40, 70, { ...read, priceChange1d: -1.25 }), signal('BHP.AX', 60, 50, { ...read, priceChange1d: 0.8 })] }} />);
      expect(within(screen.getByRole('row', { name: /^Last session/ })).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['-1.3% Tue 2 June', '+0.8% Wed 3 June']);
    });

    it('claims no day when none is stored, and still sorts by the move', () => {
      expect(moves({ priceDay: null, lastUpdated: '' }, { priceDay: null, lastUpdated: '' })[0]).toBe('Last session');
      fireEvent.click(screen.getByRole('button', { name: 'Sort by Last session' }));
      expect(screen.getByRole('rowheader', { name: /Last session/ }).getAttribute('aria-sort')).toBe('descending');
      expect(columns()).toEqual(['AAA', 'BBB']);
      fireEvent.click(screen.getByRole('button', { name: 'Sort by Last session' }));
      expect(columns()).toEqual(['BBB', 'AAA']);
    });
  });

  it('prints "-" for a move that was not read, never +0.0%, and sorts it last either way', () => {
    // A stored scan row with no day change, as Production returns it: the move is NaN, never a placeholder 0.
    holds('AAA', 'BBB');
    render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 40, 70, { close: 20, priceChange1d: Number.NaN }), signal('BBB', 60, 50, { close: 0, priceChange1d: 0 })] }} />);
    expect(within(screen.getByRole('row', { name: /^Move on Tue 2 June/ })).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['-', '+0.0%']);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Move on Tue 2 June' }));
    expect(columns()).toEqual(['BBB', 'AAA']);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Move on Tue 2 June' }));
    expect(columns()).toEqual(['BBB', 'AAA']);
  });

  it('sorts the names by a figure on a tap, in both tables, and turns the order round on a second tap', () => {
    render(<ComparisonLab data={data} />);
    const across = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((cell) => cell.textContent);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Momentum (RSI)' }));
    expect(columns()).toEqual(['AAA', 'CCC', 'BBB']);
    expect(across(scores())).toEqual(['AAA', 'CCC', 'BBB']);
    expect(screen.getByRole('rowheader', { name: /Momentum/ }).getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Momentum (RSI)' }));
    expect(columns()).toEqual(['BBB', 'CCC', 'AAA']);
    expect(screen.getByRole('rowheader', { name: /Momentum/ }).getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Score' }));
    expect(columns()).toEqual(['BBB', 'CCC', 'AAA']);
    expect(screen.getByRole('rowheader', { name: /^Score/ }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByRole('rowheader', { name: /Momentum/ }).getAttribute('aria-sort')).toBeNull();
  });

  it('chooses nothing for a reader who holds none of the scan, and says to pick two', () => {
    window.localStorage.clear();
    render(<ComparisonLab data={data} />);
    expect(screen.getByText('Pick two names to compare.')).toBeTruthy();
    expect(screen.getByText('Or start from your portfolio.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Chosen names' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.body.textContent).toContain('Scores: the latest scan');
  });

  it('adds a name from the field, by ticker or company, and says when a name is not scanned', () => {
    render(<ComparisonLab data={data} />);
    const field = screen.getByLabelText('Add a name');
    fireEvent.change(field, { target: { value: 'ZZZ' } });
    expect(screen.getByText('Not in the latest scan.')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'ddd corp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add DDD' }));
    expect(columns()).toContain('DDD');
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('asks for two names once all are removed, with Use my portfolio as the one main button', () => {
    render(<ComparisonLab data={data} />);
    for (const symbol of ['AAA', 'BBB', 'CCC']) fireEvent.click(screen.getByRole('button', { name: `Remove ${symbol}` }));
    expect(screen.getByText('Pick two names to compare.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Chosen names' })).toBeNull();
  });

  it('marks each name whose session is open as a finished day\'s, in its own row', () => {
    const open = { priceFinal: false, scoredThrough: '2026-12-16' };
    render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 50, 40, open), signal('BBB', 60, 45), signal('CCC', 70, 45, open)] }} />);
    expect(rows().map((row) => row.querySelector('[data-testid="as-of-mark"]') !== null)).toEqual([true, false, true]);
  });

  it('does not crash on a name with no score: it prints "-", sorts last and is named under the scores', () => {
    render(<ComparisonLab data={{ ...data, signals: [signal('AAA', Number.NaN, 40), signal('BBB', 60, Number.NaN), signal('CCC', 70, 45)] }} />);
    const under = screen.getByRole('region', { name: 'Scores and signals' });
    expect(within(under).getByText('AAA is not scored yet.')).toBeTruthy();
    expect(within(scores()).getByRole('row', { name: /^Score/ }).textContent).toBe('Score-6070');
    expect(document.body.textContent).not.toContain('NaN');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Score' }));
    expect(columns()).toEqual(['CCC', 'BBB', 'AAA']);
    // Missing figures go last whichever way the names are sorted, and ties fall back to the ticker.
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Momentum (RSI)' }));
    expect(columns()).toEqual(['CCC', 'AAA', 'BBB']);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Momentum (RSI)' }));
    expect(columns()).toEqual(['AAA', 'CCC', 'BBB']);
  });

  it('says "Not scored yet." when no chosen name has a score', () => {
    render(<ComparisonLab data={{ ...data, signals: [signal('AAA', Number.NaN, 40), signal('BBB', Number.POSITIVE_INFINITY, 45)] }} />);
    expect(within(screen.getByRole('region', { name: 'Scores and signals' })).getByText('Not scored yet.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('prints scores rounded, so 80.2 and 79.6 are the same score and neither sorts ahead', () => {
    render(<ComparisonLab data={{ ...data, signals: [signal('AAA', 80.2, 40), signal('BBB', 79.6, 45)] }} />);
    expect(within(scores()).getByRole('row', { name: /^Score/ }).textContent).toBe('Score8080');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Score' }));
    expect(columns()).toEqual(['AAA', 'BBB']);
  });

  it('refuses a seventh name out loud and leaves the six alone', () => {
    const many = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'].map((t, i) => signal(t, 10 + i, 40));
    render(<ComparisonLab data={{ ...data, signals: many }} />);
    for (const t of ['DDD', 'EEE', 'FFF']) {
      fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: t } });
      fireEvent.click(screen.getByRole('button', { name: `Add ${t}` }));
    }
    expect(chosen()).toHaveLength(6);
    fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: 'GGG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add GGG' }));
    const notice = screen.getByText('Six at most.').closest('[role="status"]')!;
    expect(notice.textContent!.replace(/\s+/g, ' ')).toContain('Remove one to add another.');
    expect(chosen().map((row) => row!.slice(0, 3))).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF']);
    // Six names, six colours, none used twice.
    expect(new Set(rows().map((row) => row.querySelector('[data-line-dot]')!.className.match(/bg-series-\d/)?.[0])).size).toBe(6);
  });
});

describe('Use my portfolio', () => {
  const signedIn = { ...data, mode: 'supabase' as const, portfolio: [{ ...demoDashboardData.portfolio[0], symbol: 'CCC' }] };

  it('uses the signed-in portfolio even when the phone has a different Solo book', () => {
    window.localStorage.setItem('lyra.portfolio.holdings', JSON.stringify([{ symbol: 'AAA', quantity: 1, averageBuyPrice: 10 }]));
    const { rerender } = render(<ComparisonLab data={signedIn} />);
    expect(chosen()[0]).toContain('CCC');
    rerender(<ComparisonLab data={{ ...signedIn, portfolio: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Use my portfolio/i }));
    expect(screen.getByText('No holdings match the latest scan.')).toBeTruthy();
    expect(chosen()[0]).toContain('CCC');
  });

  it('takes its warning away once the reader adds a name or removes one', () => {
    const { rerender } = render(<ComparisonLab data={signedIn} />);
    rerender(<ComparisonLab data={{ ...signedIn, portfolio: [] }} />);
    const warn = () => screen.queryByText('No holdings match the latest scan.');
    fireEvent.click(screen.getByRole('button', { name: /Use my portfolio/i }));
    expect(warn()).not.toBeNull();
    // "Your choice is unchanged" stops being true the moment the choice changes.
    fireEvent.change(screen.getByLabelText('Add a name'), { target: { value: 'AAA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add AAA' }));
    expect(warn()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Use my portfolio/i }));
    expect(warn()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }));
    expect(warn()).toBeNull();
  });

  it('is the main button with nothing chosen, and a quiet one under chosen names', () => {
    window.localStorage.clear();
    const { unmount } = render(<ComparisonLab data={data} />);
    const empty = screen.getByRole('button', { name: /Use my portfolio/i }).className;
    unmount();
    holds('AAA', 'BBB');
    render(<ComparisonLab data={data} />);
    expect(screen.getByRole('button', { name: /Use my portfolio/i }).className).not.toBe(empty);
  });
});
