// @vitest-environment jsdom
/** The dated chart the stock page leads with (v3 review, money screens, 2), and the price paid drawn on it. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TickerLeadChart } from '@/components/tickers/TickerLeadChart';
import { pricePaid } from '@/components/tickers/price-paid';
import type { PortfolioHolding } from '@/types/scanner';

afterEach(() => { cleanup(); window.sessionStorage.clear(); });

// A close every calendar day through 23 Dec 2026: 100 a year back, rising by one a day, so the last month runs 435 to 465.
const points = Array.from({ length: 366 }, (_, i) => ({ date: new Date(Date.UTC(2025, 11, 23 + i)).toISOString().slice(0, 10), value: 100 + i }));
const usd = { currency: 'USD', points };
const days = (box: HTMLElement) => [...box.querySelectorAll('[data-foot-day]')].map((day) => day.textContent);
const levels = (box: HTMLElement) => [...box.querySelectorAll('[data-level]')].map((line) => Number(line.getAttribute('data-level')));

describe('the chart the stock page leads with', () => {
  it('keeps the daily quote separate from the change between the two drawn closes', () => {
    const series = { currency: 'USD', points: [
      { date: '2025-12-23', value: 60 },
      { date: '2026-09-23', value: 75 },
      { date: '2026-11-23', value: 100 },
      { date: '2026-12-22', value: 89 },
      { date: '2026-12-23', value: 90 },
    ] };
    render(<TickerLeadChart symbol="NVDA" series={series} dayChangePct={1.1} />);
    for (const [range, change] of [['1M', '-10.0%'], ['3M', '+20.0%'], ['1Y', '+50.0%']] as const) {
      fireEvent.click(screen.getByRole('radio', { name: range }));
      expect(screen.getByText('1 day +1.1%')).toBeTruthy();
      expect(screen.getByText(`${range} closes ${change}`)).toBeTruthy();
    }
  });

  it('measures its year from the close a year back once that arrives, and from its first close until then', async () => {
    const series = { currency: 'USD', points: [{ date: '2026-01-02', value: 125 }, { date: '2026-11-30', value: 100 }, { date: '2026-12-01', value: 99 }, { date: '2026-12-31', value: 90 }] };
    let arrive: (points: typeof series.points) => void = () => undefined;
    const earlier = new Promise<typeof series.points>((resolve) => { arrive = resolve; });
    const { container } = render(<TickerLeadChart symbol="NWR" series={series} earlier={earlier} />);
    // A month back from 31 December is 30 November, as How it is doing has it, and not 1 December.
    expect(screen.getByText('1M closes -10.0%')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(screen.getByText('1Y closes -28.0%')).toBeTruthy();
    await act(async () => arrive([{ date: '2025-12-31', value: 120 }]));
    expect(screen.getByText('1Y closes -25.0%')).toBeTruthy();
    expect(days(container)[0]).toBe('31 Dec 2025');
    expect(screen.getByRole('radio', { name: '1Y' }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens on the range last chosen for the stock, unless the page says which range to open on', () => {
    const chosen = () => screen.getAllByRole('radio').find((radio) => radio.getAttribute('aria-checked') === 'true')!.textContent;
    render(<TickerLeadChart symbol="NVDA" series={usd} />);
    fireEvent.click(screen.getByRole('radio', { name: '3M' }));
    cleanup();
    render(<TickerLeadChart symbol="NVDA" series={usd} />);
    expect(chosen()).toBe('3M');
    cleanup();
    render(<TickerLeadChart symbol="NVDA" series={usd} opensOn="1Y" />);
    expect(chosen()).toBe('1Y');
    cleanup();
    render(<TickerLeadChart symbol="KSL" series={usd} />);
    expect(chosen()).toBe('1M');
  });

  it('labels short history by its first actual close and never guesses a daily move', () => {
    render(<TickerLeadChart symbol="NVDA" series={{ currency: 'USD', points: points.slice(-3) }} />);
    expect(screen.getByText('Closes since 21 Dec +0.4%')).toBeTruthy();
    expect(screen.queryByText(/^1 day /)).toBeNull();
  });

  it('opens on a month, with its first, middle and last day and the prices beside it', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} />);
    expect(days(container)).toEqual(['23 Nov', '8 Dec', '23 Dec']);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('NVDA daily closes over a month, from US$435.00 to US$465.00');
    expect(container.querySelector('[data-price-chart]')?.textContent).toContain('460');
    expect(screen.getAllByRole('radio').map((option) => option.textContent)).toEqual(['1M', '3M', '1Y']);
  });

  it('shows a sourced split on its actual close with a keyboard link from unsorted closes', () => {
    const split = { kind: 'split' as const, eventDate: '2026-03-13', timing: 'before-close' as const, sourceUrl: 'https://issuer.example/events/split' };
    const series = { currency: 'USD', points: [
      { date: '2026-03-16', value: 103 }, { date: '2026-03-12', value: 101 }, { date: '2026-03-13', value: 102 },
    ] };
    const { container } = render(<TickerLeadChart symbol="NVDA" series={series} chartEvent={split} />);
    expect(container.querySelector('[data-event]')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Split ex-date 13 Mar 2026, marked on its close');
    const source = screen.getByRole('link', { name: /Split ex-date 13 Mar 2026.*Read original source/ });
    expect(source.getAttribute('href')).toBe(split.sourceUrl);
    source.focus();
    expect(document.activeElement).toBe(source);
  });

  it('withholds a marker and source link when its close is missing or its date is a holiday', () => {
    const split = { kind: 'split' as const, eventDate: '2026-03-13', timing: 'before-close' as const, sourceUrl: 'https://issuer.example/events/split' };
    const series = { currency: 'USD', points: [
      { date: '2026-03-12', value: 101 }, { date: '2026-03-16', value: 103 },
    ] };
    const { container, rerender } = render(<TickerLeadChart symbol="NVDA" series={series} chartEvent={split} />);
    expect(container.querySelector('[data-event]')).toBeNull();
    expect(screen.queryByRole('link', { name: /original source/ })).toBeNull();
    rerender(<TickerLeadChart symbol="NVDA" series={series} chartEvent={{ ...split, eventDate: '2026-01-01' }} />);
    expect(container.querySelector('[data-event]')).toBeNull();
    expect(screen.queryByRole('link', { name: /original source/ })).toBeNull();
  });

  it('draws the range the reader picks, with the year on a day from another year', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} />);
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(days(container)[0]).toBe('23 Dec 2025');
    expect(days(container)[2]).toBe('23 Dec');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('over a year, from US$100.00 to US$465.00');
  });

  it('draws the level and the price paid across it and names both under it', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} accountLevel={470} paid={440} />);
    expect(levels(container)).toEqual([470, 440]);
    const named = container.querySelector('[data-chart-lines]')?.textContent ?? '';
    expect(named).toContain('Your levelUS$470.00');
    expect(named).toContain('You paidUS$440.00');
    expect(named).not.toContain('off this chart');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('with your level US$470.00, you paid US$440.00');
  });

  it('names a price far from the closes and says it is off the chart, never drawing it', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} paid={166} />);
    expect(levels(container)).toEqual([]);
    expect(container.querySelector('[data-chart-lines]')?.textContent).toBe('You paidUS$166.00 · off this chart');
    // A year of closes reaches back to it, so there it is drawn.
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(levels(container)).toEqual([166]);
    expect(container.querySelector('[data-chart-lines]')?.textContent).toBe('You paidUS$166.00');
  });

  it('draws one more named price for a page that opens the name, on the range that page asks for', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} marked={{ name: 'Saved at', value: 380 }} opensOn="3M" />);
    expect(screen.getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true');
    expect(levels(container)).toEqual([380]);
    expect(container.querySelector('[data-chart-lines]')?.textContent).toBe('Saved atUS$380.00');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('NVDA daily closes over three months, from US$374.00 to US$465.00, with saved at US$380.00');
    cleanup();
    // A week is not one of this chart's ranges, and a price that is not one draws no line.
    const other = render(<TickerLeadChart symbol="NVDA" series={usd} marked={{ name: 'Saved at', value: Number.NaN }} opensOn="1W" />).container;
    expect(screen.getByRole('radio', { name: '1M' }).getAttribute('aria-checked')).toBe('true');
    expect(other.querySelector('[data-chart-lines]')).toBeNull();
  });

  it('names no line when the reader has none', () => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={usd} paid={null} />);
    expect(container.querySelector('[data-chart-lines]')).toBeNull();
  });

  it('draws nothing with no read, one close or no currency', () => {
    expect(render(<TickerLeadChart symbol="NVDA" />).container.innerHTML).toBe('');
    expect(render(<TickerLeadChart symbol="NVDA" series={{ currency: 'USD', points: points.slice(-1) }} />).container.innerHTML).toBe('');
    expect(render(<TickerLeadChart symbol="NVDA" series={{ currency: '', points }} />).container.innerHTML).toBe('');
  });
});

describe('sourced event marker limits in both markets', () => {
  const sourceUrl = 'https://issuer.example.test/news/dated-release';
  const close = (date: string, value: number) => ({ date, value });

  it.each([
    ['US March split', '2026-03-13', [close('2026-03-16', 103), close('2026-03-12', 101), close('2026-03-13', 102)]],
    ['US June split', '2026-06-12', [close('2026-06-15', 103), close('2026-06-11', 101), close('2026-06-12', 102)]],
  ] as [string, string, { date: string; value: number }[]][])('%s stays on the open Friday ex-date, not the following Monday', (_name, eventDate, points) => {
    const { container } = render(<TickerLeadChart symbol="NVDA" series={{ currency: 'USD', points }} chartEvent={{ kind: 'split', eventDate, timing: 'before-close', sourceUrl }} />);
    expect(container.querySelectorAll('[data-event]')).toHaveLength(1);
    const label = screen.getByRole('img').getAttribute('aria-label') ?? '';
    expect(label).toContain(`Split ex-date ${new Date(`${eventDate}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`);
    const link = screen.getByRole('link', { name: /Read original source/ });
    expect(link.getAttribute('href')).toBe(sourceUrl);
    expect(link.getAttribute('tabindex')).not.toBe('-1');
    link.focus();
    expect(document.activeElement).toBe(link);
  });

  it.each([
    ['US missing Friday', '2026-03-13', [close('2026-03-12', 101), close('2026-03-16', 103)]],
    ['US New Year holiday', '2026-01-01', [close('2025-12-31', 101), close('2026-01-02', 103)]],
    ['AU Boxing Day holiday', '2026-12-28', [close('2026-12-24', 101), close('2026-12-29', 103)]],
  ] as [string, string, { date: string; value: number }[]][])('%s withholds marker, linked claim and spoken event', (_name, eventDate, points) => {
    const { container } = render(<TickerLeadChart symbol="BHP.AX" series={{ currency: 'AUD', points }} chartEvent={{ kind: 'split', eventDate, timing: 'before-close', sourceUrl }} />);
    expect(container.querySelector('[data-event]')).toBeNull();
    expect(screen.queryByRole('link', { name: /Read original source/ })).toBeNull();
    expect(screen.getByRole('img').getAttribute('aria-label')).not.toContain('Split ex-date');
  });

  it('names after-close report date and the separate next AU close for visual and keyboard readers', () => {
    const { container } = render(<TickerLeadChart symbol="BHP.AX" series={{ currency: 'AUD', points: [
      close('2026-12-23', 101), close('2026-12-24', 102), close('2026-12-29', 103),
    ] }} chartEvent={{ kind: 'earnings', eventDate: '2026-12-24', timing: 'after-close', nextSession: '2026-12-29', sourceUrl }} />);
    expect(container.querySelectorAll('[data-event]')).toHaveLength(1);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Earnings reported after close 24 Dec 2026, marked on 29 Dec 2026 close');
    expect(screen.getByRole('link', { name: /Earnings reported after close 24 Dec 2026.*29 Dec 2026.*Read original source/ }).getAttribute('href')).toBe(sourceUrl);
  });

  it('does not infer an after-close session or accept unsupported timing with a supplied session', () => {
    const series = { currency: 'AUD', points: [close('2026-12-24', 102), close('2026-12-29', 103)] };
    const event = { kind: 'earnings' as const, eventDate: '2026-12-24', timing: 'after-close' as const, sourceUrl };
    const { container, rerender } = render(<TickerLeadChart symbol="BHP.AX" series={series} chartEvent={event} />);
    expect(container.querySelector('[data-event]')).toBeNull();
    expect(screen.queryByRole('link', { name: /Read original source/ })).toBeNull();
    rerender(<TickerLeadChart symbol="BHP.AX" series={series} chartEvent={{ ...event, timing: 'unknown' as 'after-close', nextSession: '2026-12-29' }} />);
    expect(container.querySelector('[data-event]')).toBeNull();
    expect(screen.queryByRole('link', { name: /Read original source/ })).toBeNull();
  });
});

describe('the price paid', () => {
  const lot = (over: Partial<PortfolioHolding>) => ({ symbol: 'NVDA', quantity: 10, averagePrice: 160, currency: 'USD', ...over }) as PortfolioHolding;

  it('is the cost of every lot over the shares held', () => {
    expect(pricePaid([lot({})], 'nvda', 'USD')).toBe(160);
    expect(pricePaid([lot({}), lot({ quantity: 30, averagePrice: 180 })], 'NVDA', 'USD')).toBe(175);
  });

  it('reads this name only, and not a lot that was retired', () => {
    expect(pricePaid([lot({}), lot({ symbol: 'MSFT', averagePrice: 500 })], 'NVDA', 'USD')).toBe(160);
    expect(pricePaid([lot({ retired: true })], 'NVDA', 'USD')).toBeNull();
  });

  it.each([
    ['a lot with no cost saved', [lot({}), lot({ averagePrice: 0 })]],
    ['splits still being read', [lot({ splitCheck: 'pending' })]],
    ['splits that could not be read', [lot({ splitCheck: 'failed' })]],
    ['a count unclear across a split', [lot({ splitUnclear: true })]],
    ['no lot at all', []],
  ] as [string, PortfolioHolding[]][])('is not said with %s', (_name, lots) => {
    expect(pricePaid(lots, 'NVDA', 'USD')).toBeNull();
  });

  it('is not said in a currency other than the chart', () => {
    expect(pricePaid([lot({})], 'NVDA', 'AUD')).toBeNull();
    expect(pricePaid([lot({})], 'NVDA', undefined)).toBeNull();
  });
});
