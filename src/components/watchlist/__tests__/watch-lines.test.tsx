// @vitest-environment jsdom
/**
 * Watchlist v3 (watchlist-v3.html). Picture 1: every row leads with its price and the day's move beside a 30-day
 * line, all the lines on one scale and named once in the card. Picture 3: the opened name has the dated chart with
 * the reader's level dashed across it, the score, and the three readings as tiles. The closes are one read, after
 * the rows are drawn.
 */
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import type { WatchlistRow } from '@/types/scanner';

const net = vi.hoisted(() => ({
  asked: [] as Array<{ key: string; range: string }>,
  answer: (): Promise<unknown> => Promise.resolve(null),
}));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string, range: string) => {
    net.asked.push({ key, range });
    return net.answer();
  },
}));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

import { rowLines } from '@/components/watchlist/WatchLines';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { demoDashboardData } from '@/lib/demo-data';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

/** Sixty-one days to Wed 23 Dec 2026, oldest first. The thirty days a row draws start on 23 Nov. */
const DAYS = Array.from({ length: 61 }, (_, day) => new Date(Date.UTC(2026, 11, 23) - (60 - day) * 86_400_000).toISOString().slice(0, 10));
const series = (close: (day: number) => number) => ({ dates: DAYS, closes: DAYS.map((_, day) => close(day)), lastDayFinished: true });
/** AAA rises from 130 to 160 over its thirty days (+23%), BBB falls from 185 to 170 (-8%), and CCC could not be read. */
const CLOSES: ClosesBySymbol = { AAA: series((day) => 100 + day), BBB: series((day) => 200 - day / 2), CCC: null };

const base = demoDashboardData.watchlist[0]!;
const row = (symbol: string, extra: Partial<WatchlistRow>): WatchlistRow => ({ ...base, symbol, companyName: `${symbol} Corp`, levelUnchecked: false, ...extra });
const ROWS = [
  row('AAA', { currentPrice: 160, dayChangePct: 0.6, targetBuyZone: 155, distanceToTarget: 3.2, signalScore: 68, scoreDelta: 2 }),
  row('BBB', { currentPrice: 170, dayChangePct: -0.4, targetBuyZone: 210, distanceToTarget: -19, signalScore: 55, scoreDelta: -6 }),
  row('CCC', { currentPrice: 42, dayChangePct: null, targetBuyZone: null, distanceToTarget: Number.NaN }),
];

const list = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-watch-list] > li')];
const draw = () => render(<WatchTriggers rows={ROWS} signals={[]} soloMode={false} simple />).container;
const linesSpan = (container: HTMLElement) => container.querySelector('[data-lines-span]')!;

beforeEach(() => {
  installMemoryStorage();
  window.sessionStorage.clear();
  net.asked.length = 0;
  net.answer = () => Promise.resolve(CLOSES);
});
afterEach(cleanup);

describe('a 30-day line in every row (picture 1)', () => {
  it('draws the rows first and asks once for the closes: the tickers alone, for a year', async () => {
    let land: (closes: ClosesBySymbol) => void = () => {};
    net.answer = () => new Promise((resolve) => { land = resolve; });
    const container = draw();
    expect(list(container)).toHaveLength(3);
    expect(net.asked).toEqual([{ key: 'AAA,BBB,CCC', range: '1y' }]);
    // Every row keeps its line's room, and the card the room of the words that name the lines: nothing moves later.
    expect(container.querySelectorAll('[data-watch-list] [data-line-room]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-watch-list] [data-line-room] svg')).toHaveLength(0);
    expect(linesSpan(container).textContent).toBe('\u00a0');
    expect(linesSpan(container).getAttribute('aria-hidden')).toBe('true');

    land(CLOSES);
    await waitFor(() => expect(linesSpan(container).textContent).toBe('Lines show 23 Nov to Wed 23 Dec, -10% to +30%'));
    expect(linesSpan(container).hasAttribute('aria-hidden')).toBe(false);
    expect(list(container)).toHaveLength(3);
    expect(net.asked).toHaveLength(1);
  });

  it('draws each line green or red by where its thirty days ended, and never a flat line for a name with no closes', async () => {
    const container = draw();
    await waitFor(() => expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(2));
    const [aaa, bbb, ccc] = list(container);
    expect(aaa!.querySelector('[data-line-room] [data-line]')!.getAttribute('data-line')).toBe('up');
    expect(bbb!.querySelector('[data-line-room] [data-line]')!.getAttribute('data-line')).toBe('down');
    expect(ccc!.querySelector('[data-line-room]')!.childElementCount).toBe(0);
    // The line sits in the company's line, which a phone gives the row's whole width.
    expect(aaa!.querySelector('[data-company] [data-line-room]')).toBeTruthy();
  });

  it('puts every line on one scale and says the days and the scale once', () => {
    const { lines, range, words } = rowLines(CLOSES, ['AAA', 'BBB', 'CCC']);
    expect([...lines.keys()]).toEqual(['AAA', 'BBB']);
    expect(lines.get('AAA')).toHaveLength(31);
    expect(lines.get('AAA')![0]).toBe(0);
    expect(lines.get('BBB')!.at(-1)).toBeCloseTo((170 / 185 - 1) * 100, 6);
    expect(range).toEqual({ low: -10, high: 30 });
    expect(words).toBe('23 Nov to Wed 23 Dec, -10% to +30%');
    // One line has nothing to share a scale with, and no closes means no words at all.
    expect(rowLines(CLOSES, ['AAA'])).toMatchObject({ range: null, words: '23 Nov to Wed 23 Dec' });
    expect(rowLines(null, ['AAA']).words).toBeNull();
    expect(rowLines(CLOSES, ['CCC']).words).toBeNull();
  });

  it('keeps the rows as they are when the closes cannot be read', async () => {
    net.answer = () => Promise.resolve(null);
    const container = draw();
    await waitFor(() => expect(container.querySelector('[data-watch-chart]')!.textContent).toBe('Prices could not be read just now, so no chart is drawn.'));
    expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(0);
    expect(linesSpan(container).getAttribute('aria-hidden')).toBe('true');
    expect(list(container)).toHaveLength(3);
  });
});

describe('the row leads with the price and the move, and the bar says Near', () => {
  it('has the price over its move in the head, and no score chip there', async () => {
    const container = draw();
    const [aaa, bbb, ccc] = list(container);
    expect(aaa!.textContent).toContain('US$160.00');
    expect(aaa!.textContent).toContain('+0.6% last session');
    expect(bbb!.textContent).toContain('-0.4% last session');
    expect(ccc!.textContent).toContain('no day change yet');
    // The score is one tap down, on the opened name.
    const score = aaa!.querySelector('[data-row-score]')!;
    expect(score.textContent).toBe('Score 68WatchSetup score');
    expect(score.closest('[hidden]')).not.toBeNull();
    expect(aaa!.querySelectorAll('span.sr-only').length).toBeGreaterThan(0);
    fireEvent.click(within(aaa!).getByRole('button', { name: 'AAA details' }));
    expect(score.closest('[hidden]')).toBeNull();
    await waitFor(() => expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(2));
  });

  it('says Near at the end of the bar\'s line, only for a name that is near its level', async () => {
    const container = draw();
    const [aaa, bbb, ccc] = list(container);
    expect(aaa!.querySelector('[data-level-gap]')!.textContent).toBe('3% above your US$155 level Near');
    // The word and the amber come together, and a name further off has neither.
    expect(aaa!.querySelector('[data-level-fill]')!.className).toContain('bg-accent');
    expect(bbb!.querySelector('[data-level-fill]')!.className).toContain('bg-ink-2');
    expect(bbb!.querySelector('[data-level-gap]')!.textContent).toBe('19% below your US$210 level');
    // A score-only rule has no bar.
    expect(ccc!.querySelector('div[data-level-gap]')).toBeNull();
    expect(container.querySelector('[data-names-key]')!.textContent).toBe('mark is your level');
    await waitFor(() => expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(2));
    expect(container.querySelector('[data-names-key]')!.textContent).toBe('30-day lines, mark is your level');
  });

  it('has only the title and its key over the first name, and the days and the scale under the last', async () => {
    const container = draw();
    await waitFor(() => expect(linesSpan(container).getAttribute('aria-hidden')).toBeNull());
    const names = container.querySelector('[data-watch-list]')!;
    const head = within(container).getByRole('heading', { name: 'Your names' }).parentElement!;
    expect(head.contains(container.querySelector('[data-names-key]'))).toBe(true);
    // Two lines of small print here pushed the first name into the lower half of a phone.
    expect(head.textContent).toBe('Your names30-day lines, mark is your level');
    expect(head.compareDocumentPosition(names) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(names.compareDocumentPosition(linesSpan(container)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('the opened name (picture 3)', () => {
  it('keeps the chart\'s room while the closes are on their way', () => {
    net.answer = () => new Promise(() => {});
    const container = draw();
    const chart = list(container)[0]!.querySelector('[data-watch-chart]')!;
    expect(chart.getAttribute('aria-busy')).toBe('true');
    expect(chart.textContent).toBe('Loading prices for AAA.');
    expect(chart.className).toContain('min-h-[336px]');
    // A score-only rule has no level line under its chart, so its room is that much shorter.
    expect(list(container)[2]!.querySelector('[data-watch-chart]')!.className).toContain('min-h-[312px]');
  });

  it('draws a month of closes with the level dashed across it and named under it', async () => {
    const container = draw();
    const aaa = list(container)[0]!;
    await waitFor(() => expect(aaa.querySelector('[data-watch-chart] [data-price-chart]')).toBeTruthy());
    fireEvent.click(within(aaa).getByRole('button', { name: 'AAA details' }));
    const chart = aaa.querySelector<HTMLElement>('[data-watch-chart]')!;
    expect(chart.querySelector('[data-level="155"]')).toBeTruthy();
    expect(chart.querySelector('[data-chart-lines]')!.textContent).toBe('Your levelUS$155.00');
    expect(chart.querySelector('svg[role="img"]')!.getAttribute('aria-label')).toBe('AAA daily closes over a month, from US$130.00 to US$160.00, with your level US$155.00');
    expect([...chart.querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['23 Nov', '8 Dec', '23 Dec']);
    expect(within(chart).getAllByRole('radio').map((choice) => choice.textContent)).toEqual(['1M', '3M', '1Y']);
  });

  it('never moves a level onto a chart it is off: it is named with its price, and drawn once the range holds it', async () => {
    const container = draw();
    const bbb = list(container)[1]!;
    await waitFor(() => expect(bbb.querySelector('[data-watch-chart] [data-price-chart]')).toBeTruthy());
    fireEvent.click(within(bbb).getByRole('button', { name: 'BBB details' }));
    const chart = bbb.querySelector<HTMLElement>('[data-watch-chart]')!;
    expect(chart.querySelector('[data-level]')).toBeNull();
    expect(chart.querySelector('[data-chart-lines]')!.textContent).toBe('Your levelUS$210.00 · off this chart');
    fireEvent.click(within(chart).getByRole('radio', { name: '1Y' }));
    expect(chart.querySelector('[data-level="210"]')).toBeTruthy();
    expect(chart.querySelector('[data-chart-lines]')!.textContent).toBe('Your levelUS$210.00');
  });

  it('has the three readings as tiles, each with its full name, and a score-only name with no level line', async () => {
    const container = draw();
    const [aaa, , ccc] = list(container);
    const tiles = [...aaa!.querySelectorAll('dl dt')].map((name) => name.textContent);
    expect(tiles).toEqual(expect.arrayContaining(['RSI', 'MACD Histogram', 'Volume vs normal']));
    await waitFor(() => expect(aaa!.querySelector('[data-watch-chart] [data-price-chart]')).toBeTruthy());
    // CCC has no closes: one line says so, and nothing is drawn.
    expect(ccc!.querySelector('[data-watch-chart]')!.textContent).toBe('Prices could not be read just now, so no chart is drawn.');
  });
});
