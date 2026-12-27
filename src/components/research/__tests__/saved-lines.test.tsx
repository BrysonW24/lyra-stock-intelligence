// @vitest-environment jsdom
/**
 * Saved v3 (saved-v3.html). Picture 1: every saved name leads with its price and the day's move beside a 30-day
 * line, all the lines on one scale and named once in the card, with the change since it was saved and the reader's
 * note as tags under it. Picture 2: the opened name has the dated chart with the price it was saved at dashed across
 * it, opened on the range that holds the day it was saved. The new state: when the page's prices could not be read,
 * the saved names still show, with their dates and no figures.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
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

import { needsLiveData } from '@/components/DataUnavailable';
import { ResearchQueueView, type CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { rangeHolding, savedLines } from '@/components/research/SavedLines';
import { removeSaved, toggleSave, updateNote } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

/** Sixty-one days to Wed 23 Dec 2026, oldest first. The thirty days a row draws start on 23 Nov. */
const DAYS = Array.from({ length: 61 }, (_, day) => new Date(Date.UTC(2026, 11, 23) - (60 - day) * 86_400_000).toISOString().slice(0, 10));
const series = (close: (day: number) => number) => ({ dates: DAYS, closes: DAYS.map((_, day) => close(day)), lastDayFinished: true });
/** AAA rises from 130 to 160 over its thirty days (+23%), BBB falls from 185 to 170 (-8%), and CCC could not be read. */
const CLOSES: ClosesBySymbol = { AAA: series((day) => 100 + day), BBB: series((day) => 200 - day / 2), CCC: null };

const scanned: CurrentSnapshot = { score: 55, scoreDelta: -6, close: 160, dayChangePct: 1.8, closeAt: '2026-12-23T21:00:00Z', priceDay: '2026-12-23', priceFinal: true, companyName: 'Triple A', status: 'watch' };
const NOW: Record<string, CurrentSnapshot> = {
  AAA: scanned,
  BBB: { ...scanned, score: 72, close: 170, dayChangePct: -0.4, companyName: 'Triple B' },
};
const LONG_NOTE = 'Wait for the earnings call, then read the margin line again';

/**
 * Three saved names, newest save first: CCC is not in the scan, and BBB was saved 55 days before the newest close.
 * Each was saved at 03:00 UTC, which is the same day in Sydney, so the day a row prints does not depend on the machine.
 */
const keepThree = () => {
  toggleSave({ symbol: 'BBB', kind: 'ticker', savedScore: 50, savedPrice: 205, savedAt: '2026-10-30T03:00:00Z' });
  toggleSave({ symbol: 'AAA', kind: 'ticker', savedScore: 61, savedPrice: 140, savedAt: '2026-12-02T03:00:00Z', savedPriceDay: '2026-12-02', savedPriceFinal: true });
  toggleSave({ symbol: 'CCC', kind: 'ticker', label: 'Triple C', savedPrice: 50, savedAt: '2026-12-09T03:00:00Z' });
  updateNote('AAA', 'Wait for earnings');
};
/** Every request the page makes, by address, answered with this split history. */
const asked: string[] = [];
const splits = (history: Record<string, unknown>) => async (url: RequestInfo | URL) => {
  asked.push(String(url));
  return new Response(JSON.stringify({ actions: history }));
};
const row = (symbol: string) => screen.getByRole('link', { name: symbol }).closest('li') as HTMLElement;
/** The words of a row while it is closed: everything outside its opened area. */
const closedWords = (symbol: string) => {
  const copy = row(symbol).cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[hidden]').forEach((part) => part.remove());
  return copy.textContent ?? '';
};
/** A row's tags, as a sighted reader has them. */
const tags = (symbol: string) => [...row(symbol).querySelectorAll('[data-reasons] > span')].map((tag) => (tag.querySelector('[aria-hidden]') ?? tag).textContent);
const linesSpan = (container: HTMLElement) => container.querySelector('[data-lines-span]')!;
const open = (symbol: string) => fireEvent.click(screen.getByRole('button', { name: `${symbol} details` }));
const show = (current = NOW, unavailable = false) => render(<ResearchQueueView current={current} watchlist={[]} mode="supabase" unavailable={unavailable} />).container;

beforeEach(() => {
  // The morning after the newest close: Thu 24 Dec, 1pm in Sydney.
  vi.useFakeTimers({ now: new Date('2026-12-24T02:00:00Z'), toFake: ['Date'] });
  installMemoryStorage();
  net.asked.length = 0;
  asked.length = 0;
  net.answer = () => Promise.resolve(CLOSES);
  vi.stubGlobal('fetch', splits({ AAA: { splits: [] }, BBB: { splits: [] }, CCC: { splits: [] } }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a 30-day line in every saved row (picture 1)', () => {
  it('draws the rows first and asks once for the closes: the tickers alone, for a year', async () => {
    let land: (closes: ClosesBySymbol) => void = () => {};
    net.answer = () => new Promise((resolve) => { land = resolve; });
    keepThree();
    const container = show();
    expect(screen.getByRole('heading', { level: 2, name: 'Your saved names' })).toBeTruthy();
    expect(net.asked).toEqual([{ key: 'AAA,BBB,CCC', range: '1y' }]);
    // Every row keeps its line's room, and the card the room of the words that name the lines: nothing moves later.
    expect(container.querySelectorAll('[data-line-room]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(0);
    expect(linesSpan(container).textContent).toBe('\u00a0');
    expect(linesSpan(container).getAttribute('aria-hidden')).toBe('true');

    land(CLOSES);
    await waitFor(() => expect(linesSpan(container).textContent).toBe('Lines show 23 Nov to Wed 23 Dec, -10% to +30%'));
    expect(linesSpan(container).hasAttribute('aria-hidden')).toBe(false);
    expect(net.asked).toHaveLength(1);
  });

  it('draws each line green or red by where its thirty days ended, in the company line, and none for a name with no closes', async () => {
    keepThree();
    const container = show();
    await waitFor(() => expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(2));
    expect(row('AAA').querySelector('[data-company] [data-line-room] [data-line]')!.getAttribute('data-line')).toBe('up');
    expect(row('BBB').querySelector('[data-company] [data-line-room] [data-line]')!.getAttribute('data-line')).toBe('down');
    expect(row('CCC').querySelector('[data-line-room]')!.childElementCount).toBe(0);
  });

  it('leads with the price and the move, and says the change since the save with its day, then the note', async () => {
    keepThree();
    show();
    await waitFor(() => expect(tags('AAA')[0]).toBe('+14.3% since saved, 2 Dec'));
    expect(tags('AAA')).toEqual(['+14.3% since saved, 2 Dec', 'Note: Wait for earnings']);
    expect(tags('BBB')).toEqual(['-17.1% since saved, 30 Oct']);
    // Not in the scan: the day it was saved, and no figure.
    expect(tags('CCC')).toEqual(['Saved 9 Dec']);
    expect(row('AAA').textContent).toContain('US$160.00');
    expect(row('AAA').textContent).toContain('+1.8% ');
    expect(row('BBB').textContent).toContain('-0.4% ');
    // The counts are two pills. With a name that has no score now, nothing says how many score higher.
    expect([...document.querySelectorAll('[data-saved-counts] li')].map((count) => count.textContent)).toEqual(['3 saved']);
  });

  it('counts the names whose score is higher than when they were saved', () => {
    keepThree();
    removeSaved('CCC');
    show();
    // AAA went from 61 to 55, BBB from 50 to 72.
    expect([...document.querySelectorAll('[data-saved-counts] li')].map((count) => count.textContent)).toEqual(['2 saved', '1 scoring higher']);
  });

  it('writes a long note as a line of words under the tags, never as a tag', () => {
    keepThree();
    updateNote('AAA', LONG_NOTE);
    show();
    expect(tags('AAA').some((tag) => tag?.startsWith('Note'))).toBe(false);
    expect(row('AAA').querySelector('[data-saved-note]')!.textContent).toBe(`Note: ${LONG_NOTE}`);
  });

  it('puts every line on one scale and says the days and the scale once', () => {
    const { lines, range, words } = savedLines(CLOSES, ['AAA', 'BBB', 'CCC']);
    expect([...lines.keys()]).toEqual(['AAA', 'BBB']);
    expect(lines.get('AAA')).toHaveLength(31);
    expect(range).toEqual({ low: -10, high: 30 });
    expect(words).toBe('23 Nov to Wed 23 Dec, -10% to +30%');
    expect(savedLines(CLOSES, ['AAA'])).toMatchObject({ range: null, words: '23 Nov to Wed 23 Dec' });
    expect(savedLines(null, ['AAA']).words).toBeNull();
  });
});

describe('the opened name (picture 2)', () => {
  it('dashes the price it was saved at across a month of closes and names it under them', async () => {
    keepThree();
    show();
    open('AAA');
    const chart = () => row('AAA').querySelector<HTMLElement>('[data-saved-chart]')!;
    await waitFor(() => expect(chart().querySelector('[data-level="140"]')).toBeTruthy());
    expect(chart().querySelector('[data-chart-lines]')!.textContent).toBe('Saved atUS$140.00');
    expect(chart().querySelector('svg[role="img"]')!.getAttribute('aria-label')).toBe('AAA daily closes over a month, from US$130.00 to US$160.00, with saved at US$140.00');
    expect(within(chart()).getByRole('radio', { name: '1M' }).getAttribute('aria-checked')).toBe('true');
    // Under it: the score and price when saved, then now with the change, as the drawing lists them.
    expect(within(row('AAA')).getByText('When saved, Wed 2 Dec close')).toBeTruthy();
    expect(within(row('AAA')).getByText('score 61 · US$140.00')).toBeTruthy();
    expect(within(row('AAA')).getByText('score 55 · US$160.00').parentElement!.textContent).toBe('score 55 · US$160.00 +14.3%');
  });

  it('opens on the range that holds the day it was saved', async () => {
    keepThree();
    show();
    open('BBB');
    const chart = () => row('BBB').querySelector<HTMLElement>('[data-saved-chart]')!;
    // Saved 55 days before the newest close: a month would not show that day.
    await waitFor(() => expect(within(chart()).getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true'));
    await waitFor(() => expect(chart().querySelector('[data-level="205"]')).toBeTruthy());
    expect(chart().querySelector('[data-chart-lines]')!.textContent).toBe('Saved atUS$205.00');
  });

  it('gives the shortest range that reaches the saved day, a year past that, and a month with no day', () => {
    const newest = '2026-12-23';
    expect(rangeHolding('2026-12-02', newest)).toBe('1M');
    expect(rangeHolding('2026-11-23', newest)).toBe('1M');
    expect(rangeHolding('2026-11-22', newest)).toBe('3M');
    expect(rangeHolding('2026-09-23', newest)).toBe('3M');
    expect(rangeHolding('2026-09-22', newest)).toBe('1Y');
    expect(rangeHolding('2024-01-05', newest)).toBe('1Y');
    expect(rangeHolding(null, newest)).toBe('1M');
    expect(rangeHolding('not a day', newest)).toBe('1M');
    // A save after the newest close, as on a morning before the day's prices are in.
    expect(rangeHolding('2026-12-24', newest)).toBe('1M');
  });

  it('draws no saved price after a share split: the two are in different shares', async () => {
    vi.stubGlobal('fetch', splits({ AAA: { splits: [{ date: '2026-12-10', factor: 2 }] }, BBB: { splits: [] } }));
    keepThree();
    show();
    open('AAA');
    expect(await within(row('AAA')).findByText('A share split since then is counted in the change, not in these two prices.')).toBeTruthy();
    const chart = () => row('AAA').querySelector<HTMLElement>('[data-saved-chart]')!;
    await waitFor(() => expect(chart().querySelector('[data-price-chart]')).toBeTruthy());
    expect(chart().querySelector('[data-level]')).toBeNull();
    expect(chart().querySelector('[data-chart-lines]')).toBeNull();
  });

  it('keeps the chart\'s room while the closes are on their way, and says so in one line when they cannot be read', async () => {
    net.answer = () => new Promise(() => {});
    keepThree();
    show();
    open('AAA');
    const waiting = row('AAA').querySelector('[data-saved-chart]')!;
    expect(waiting.getAttribute('aria-busy')).toBe('true');
    expect(waiting.textContent).toBe('Loading prices for AAA.');
    cleanup();
    net.answer = () => Promise.resolve(null);
    const container = show();
    await waitFor(() => expect(row('AAA').querySelector('[data-saved-chart]')!.textContent).toBe('Prices could not be read just now, so no chart is drawn.'));
    expect(container.querySelectorAll('[data-line-room] svg')).toHaveLength(0);
    expect(linesSpan(container).getAttribute('aria-hidden')).toBe('true');
  });
});

describe('the page\'s prices could not be read', () => {
  it('still shows the saved names with their dates, and no figure, line or chart', () => {
    keepThree();
    const container = show({}, true);
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('Prices could not be read just now.');
    expect(notice.textContent).toContain('Your saved names are still here.');
    expect(tags('AAA')).toEqual(['Saved 2 Dec', 'Note: Wait for earnings']);
    expect(tags('BBB')).toEqual(['Saved 30 Oct']);
    expect(tags('CCC')).toEqual(['Saved 9 Dec']);
    expect([...container.querySelectorAll('[data-saved-counts] li')].map((count) => count.textContent)).toEqual(['3 saved']);
    // No closes and no split history are asked for, so nothing can arrive later and draw a figure.
    expect(net.asked).toEqual([]);
    expect(asked.filter((url) => url.includes('/api/holdings/'))).toEqual([]);
    expect(container.querySelector('[data-line-room]')).toBeNull();
    expect(container.querySelector('[data-lines-span]')).toBeNull();
    expect(container.querySelector('[data-saved-chart]')).toBeNull();
    for (const symbol of ['AAA', 'BBB', 'CCC']) expect(closedWords(symbol)).not.toMatch(/[%$]/);
    // The line under the list says where the names are kept, and names no close.
    expect(screen.getByText(/Saved on this device\./).textContent).not.toMatch(/Scores|close/);

    // The name still opens: what was kept when it was saved, the note, and the way out. Nothing says "now".
    open('AAA');
    expect(within(row('AAA')).getByText('score 61 · US$140.00')).toBeTruthy();
    expect(within(row('AAA')).queryByText(/^Now|^Latest/)).toBeNull();
    expect(within(row('AAA')).getByRole('link', { name: 'Open AAA' })).toBeTruthy();
    expect(within(row('AAA')).getByRole('button', { name: 'Remove AAA' })).toBeTruthy();
    // The reader's list was not read either, so nothing says whether the name is on it.
    expect(within(row('AAA')).queryByRole('button', { name: 'Add to Watchlist' })).toBeNull();
    expect(within(row('AAA')).queryByRole('link', { name: 'On Watchlist' })).toBeNull();
  });

  it('is left to the page: the stand-in for a failed read does not take Saved', () => {
    expect(needsLiveData('/saved')).toBe(false);
    expect(needsLiveData('/portfolio')).toBe(true);
  });
});
