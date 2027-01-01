// @vitest-environment jsdom
/**
 * explore-charts-v3.html, the Markets and Commodities tabs on Production: Lyra's recorded closes drawn in the
 * drawing's order (one chart leads, a tile with its own small line for each of the others), in place of "not connected".
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChartsTabs } from '@/components/charts/ChartsTabs';
import type { ChartedRead, ChartedSeries } from '@/lib/world/charted';

afterEach(cleanup);

const shownText = () => (document.body.textContent ?? '').replace(/\u00a0/g, ' ');
const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** Sessions on consecutive weekdays ending Wed 23 Dec 2026, oldest first. */
function weekdays(count: number): string[] {
  const days: string[] = [];
  const day = new Date('2026-12-23T12:00:00Z');
  while (days.length < count) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) days.unshift(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return days;
}

const series = (over: Partial<ChartedSeries> & Pick<ChartedSeries, 'symbol' | 'name' | 'tab' | 'kind' | 'closes'>): ChartedSeries => ({ days: weekdays(over.closes.length), ...over });

const gold = series({ symbol: 'GC=F', name: 'Gold', tab: 'Commodities', kind: 'commodity', per: 'troy ounce', closes: [4400, 4500, 4545] });
const oil = series({ symbol: 'CL=F', name: 'Crude oil', tab: 'Commodities', kind: 'commodity', per: 'barrel', closes: [60, 58.4, 57.83] });
const sp = series({ symbol: '^GSPC', name: 'S&P 500', tab: 'Markets', kind: 'index', closes: [6700, 6800, 6845.5] });
const asx = series({ symbol: '^AXJO', name: 'ASX 200', tab: 'Markets', kind: 'index', closes: [8900, 8850, 8850] });
const ok = (...all: ChartedSeries[]): ChartedRead => ({ status: 'ok', series: all });

const tabs = (stored?: ChartedRead) => render(<ChartsTabs portfolio={null} pageMode="supabase" defaultTab="Economy" stored={stored} />);

describe('the tab row', () => {
  it('is one row that scrolls sideways, as drawn, not two lines', () => {
    tabs();
    const row = screen.getByRole('button', { name: 'Commodities' }).parentElement!;
    expect(row.className).toMatch(/overflow-x-auto/);
    expect(row.className).not.toMatch(/flex-wrap/);
  });
});

describe('Commodities, with recorded closes', () => {
  it('leads with the first series: its close in US dollars, how far it moved since the close before, and the day of the close', () => {
    tabs(ok(sp, gold, oil));
    open('Commodities');
    const lead = screen.getByRole('region', { name: 'Gold' });
    expect(within(lead).getByText('US$4,545')).toBeTruthy();
    // The move is against the recorded close before, which is the day before only when no day was missed: never "today".
    expect(lead.textContent).toContain('+US$45.00 (+1.0%)');
    expect(lead.textContent).toContain('since the close before');
    expect(lead.textContent).not.toMatch(/today|on the day/);
    expect(lead.textContent).toContain('Futures, US dollars per troy ounce · At the close Wed 23 Dec');
    expect(within(lead).getByRole('img').getAttribute('aria-label')).toBe('Gold, from US$4,400 on Mon 21 Dec to US$4,545 on Wed 23 Dec');
    expect(shownText()).not.toContain('not connected');
    expect(shownText()).not.toContain('S&P 500');
  });

  it.each([[3.129, '+0.1%'], [3.121, '-0.1%']])('gives the percent alone when the money moved is under a cent, at %d', (last, pct) => {
    tabs(ok(series({ symbol: 'NG=F', name: 'Natural gas', tab: 'Commodities', kind: 'commodity', per: 'MMBtu', closes: [3.1, 3.125, last] })));
    open('Commodities');
    const lead = screen.getByRole('region', { name: 'Natural gas' });
    expect(within(lead).getByText(pct)).toBeTruthy();
    expect(lead.textContent).not.toMatch(/US\$0\.00|\(/);
  });

  it('gives each other series a tile with its own line, its close and its move, and a tile puts its chart in the lead', () => {
    tabs(ok(gold, oil));
    open('Commodities');
    const more = screen.getByRole('region', { name: 'One more commodity' });
    const tile = within(more).getByRole('button', { name: /Crude oil/ });
    // The change over the line beside the name, the line, then the close with the newest move.
    expect(tile.querySelector('[data-tile-since]')?.textContent).toBe('-3.6%');
    expect(tile.querySelector('[data-line]')?.getAttribute('data-line')).toBe('down');
    expect(tile.textContent).toContain('US$57.83');
    expect(tile.querySelector('[data-tile-day]')?.textContent).toBe('-1.0%');
    fireEvent.click(tile);
    expect(screen.getByRole('region', { name: 'Crude oil' }).textContent).toContain('US$57.83');
    const back = within(screen.getByRole('region', { name: 'One more commodity' })).getByRole('button', { name: /Gold/ });
    expect(back.textContent).toContain('US$4,545');
    expect(back.querySelector('[data-tile-day]')?.textContent).toBe('+1.0%');
  });

  it('says once, over the tiles, the days the lines run and what the last figure is', () => {
    const copper = series({ symbol: 'HG=F', name: 'Copper', tab: 'Commodities', kind: 'commodity', per: 'pound', closes: [4.1, 4.2, 4.25] });
    tabs(ok(gold, oil, copper));
    open('Commodities');
    const more = screen.getByRole('region', { name: 'Two more commodities' });
    expect(more.textContent).toContain('Lines run Mon 21 Dec to Wed 23 Dec.');
    expect(more.textContent).toContain('The last figure is the move since the close before.');
    // Lines on the same days do not each repeat them, and are drawn on one scale, named once.
    expect(more.querySelector('[data-line-days]')).toBeNull();
    expect(more.querySelector('[data-line-range]')?.textContent).toMatch(/^Every chart runs from -\d+% to \+\d+%\.$/);
  });

  it('says on each tile what the price buys and the day it is from, so an old price never passes for the lead\'s day', () => {
    const copper = series({ symbol: 'HG=F', name: 'Copper', tab: 'Commodities', kind: 'commodity', per: 'pound', closes: [4.1, 4.25], days: ['2026-11-30', '2026-12-01'] });
    tabs(ok(gold, oil, copper));
    open('Commodities');
    const more = within(screen.getByRole('region', { name: 'Two more commodities' }));
    // A screen reader hears the unit and the day of every tile; a close from another day than the lead's is also printed.
    expect(more.getByRole('button', { name: /Crude oil/ }).getAttribute('aria-label')).toBe('Crude oil: US$57.83 per barrel at the close Wed 23 Dec, -1.0% since the close before, -3.6% since 21 Dec');
    expect(more.getByRole('button', { name: /Crude oil/ }).textContent).not.toContain('Close ');
    expect(more.getByRole('button', { name: /Copper/ }).getAttribute('aria-label')).toContain('Copper: US$4.25 per pound at the close Tue 1 Dec');
    expect(more.getByRole('button', { name: /Copper/ }).textContent).toContain('Close Tue 1 Dec');
    // Lines that start on different days each say their own.
    expect(more.getByRole('button', { name: /Copper/ }).querySelector('[data-line-days]')?.textContent).toMatch(/30 Nov.* to .*1 Dec/);
    // In the lead it names the same unit and its own day.
    fireEvent.click(more.getByRole('button', { name: /Copper/ }));
    expect(screen.getByRole('region', { name: 'Copper' }).textContent).toContain('Futures, US dollars per pound · At the close Tue 1 Dec');
  });

  it('names where the closes come from', () => {
    tabs(ok(gold));
    open('Commodities');
    expect(shownText()).toContain('Closes: Yahoo Finance, recorded by Lyra');
    // One series has no tiles under it.
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('Markets, with recorded closes', () => {
  it('writes an index as a level with no dollar sign, and a day with no change as +0.0%', () => {
    tabs(ok(sp, asx, gold));
    open('Markets');
    const lead = screen.getByRole('region', { name: 'S&P 500' });
    expect(within(lead).getByText('6,846')).toBeTruthy();
    expect(lead.textContent).toContain('At the close Wed 23 Dec');
    expect(lead.textContent).not.toContain('$');
    const asxTile = within(screen.getByRole('region', { name: 'One more market' })).getByRole('button', { name: /ASX 200/ });
    expect(asxTile.textContent).toContain('8,850');
    expect(asxTile.querySelector('[data-tile-day]')?.textContent).toBe('+0.0%');
    expect(asxTile.getAttribute('aria-label')).toContain('ASX 200: 8,850 at the close Wed 23 Dec');
    expect(shownText()).not.toContain('Gold');
  });
});

describe('the leading chart', () => {
  it('draws the line in percent from where the period starts, with its scale down the side and its days along the foot', () => {
    tabs(ok(sp, asx));
    open('Markets');
    const lead = screen.getByRole('region', { name: 'S&P 500' });
    const chart = lead.querySelector('[data-price-chart]')!;
    // 6,700 to 6,845.5 is +2.2%: gridlines at whole percents from nought.
    expect(chart.textContent).toContain('+3%');
    expect(chart.textContent).toContain('0%');
    expect([...chart.querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['21 Dec', '23 Dec']);
    // A price keeps green and red.
    expect(chart.querySelector('[data-line]')?.getAttribute('class')).toContain('stroke-positive');
  });

  it('sits beside the tiles from 1280, and alone where there is one series', () => {
    tabs(ok(sp, asx, gold));
    open('Markets');
    expect(screen.getByTestId('stored-charts').className).toContain('xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]');
    open('Commodities');
    expect(screen.getByTestId('stored-charts').className).not.toContain('xl:grid-cols');
  });
});

describe('the period switch', () => {
  it('offers only the periods the record reaches, and Max for the rest', () => {
    // 90 sessions is about four months: one and three months are covered, and there is more beyond three.
    const long = series({ symbol: 'GC=F', name: 'Gold', tab: 'Commodities', kind: 'commodity', closes: Array.from({ length: 90 }, (_, i) => 4000 + i) });
    tabs(ok(long));
    open('Commodities');
    const periods = within(screen.getByRole('radiogroup', { name: 'Period for Gold' })).getAllByRole('radio');
    expect(periods.map((p) => p.textContent)).toEqual(['1M', '3M', 'Max']);
    expect(periods.find((p) => p.getAttribute('aria-checked') === 'true')?.textContent).toBe('3M');
    fireEvent.click(periods[0]!);
    // One month back from Wed 23 Dec is Mon 23 Nov.
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^Gold, from US\$4,0\d\d on Mon 23 Nov to US\$4,089 on Wed 23 Dec$/);
    expect([...document.querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['23 Nov', '8 Dec', '23 Dec']);
    fireEvent.click(periods[2]!);
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^Gold, from US\$4,000 on /);
  });

  it('sets the tiles\' lines as well as the lead\'s: one period for the tab', () => {
    const long = (symbol: string, name: string, start: number) => series({ symbol, name, tab: 'Commodities', kind: 'commodity', closes: Array.from({ length: 90 }, (_, i) => start + i) });
    tabs(ok(long('GC=F', 'Gold', 4000), long('CL=F', 'Crude oil', 50)));
    open('Commodities');
    const more = () => screen.getByRole('region', { name: 'One more commodity' });
    // Three months is 92 days, so back from Wed 23 Dec the lines start on Tue 22 Sep.
    expect(more().textContent).toContain('Lines run 22 Sep to Wed 23 Dec.');
    const before = more().querySelector('[data-tile-since]')!.textContent;
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(more().textContent).toContain('Lines run 23 Nov to Wed 23 Dec.');
    expect(more().querySelector('[data-tile-since]')!.textContent).not.toBe(before);
    // A tile put in the lead keeps the period picked.
    fireEvent.click(within(more()).getByRole('button', { name: /Crude oil/ }));
    expect(screen.getByRole('radio', { name: '1M' }).getAttribute('aria-checked')).toBe('true');
  });

  it('has no switch when the record is shorter than a month', () => {
    tabs(ok(gold));
    open('Commodities');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});

describe('when the closes could not be read', () => {
  it('says so in red with a way to try again, and draws nothing', () => {
    tabs({ status: 'failed' });
    open('Commodities');
    expect(screen.getByRole('alert').textContent).toContain('These charts did not load.');
    expect(shownText()).toContain('Nothing is shown rather than something out of date.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(shownText()).not.toContain('not connected');
  });
});

describe('when nothing is recorded', () => {
  it('says what is not drawn, as before, for a read with no series and for Solo with no record', () => {
    tabs(ok());
    open('Commodities');
    expect(shownText()).toContain('No commodity charts yet.');
    cleanup();
    tabs({ status: 'none' });
    open('Markets');
    expect(shownText()).toContain('No market charts yet.');
  });
});
