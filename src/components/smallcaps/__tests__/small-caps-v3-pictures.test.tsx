// @vitest-environment jsdom
/** Small companies with prices, as explore-small-caps-v3.html draws it: the day, the map, the rows, one theme's line, and an opened name's price. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';

const { asked, address, read } = vi.hoisted(() => ({
  asked: [] as string[],
  address: { words: '' },
  read: { closes: null as unknown, index: null as unknown, wait: false },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useSearchParams: () => new URLSearchParams(address.words) }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string) => {
    asked.push(key);
    return read.wait ? new Promise(() => {}) : Promise.resolve(read.closes);
  },
}));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: async () => (read.index ? { indices: { USD: read.index, AUD: null } } : null) }));

import { averageLine, smallCapsDay, type ClosesByName } from '@/components/smallcaps/day';
import { SmallCapPrice } from '@/components/smallcaps/SmallCapPrice';
import { SmallCapsList } from '@/components/smallcaps/SmallCapsList';
import { finishedCloses } from '@/components/radar/finished-closes';
import { lastCloseFigure } from '@/components/radar/OpenedPrice';
import { rowCloses } from '@/components/radar/useRowCloses';
import { listingRun } from '@/components/ipos/listing-run';
import type { SmallCapRow } from '@/lib/small-caps-view';

/** Every weekday up to Thu 24 Dec 2026, oldest first. */
const weekdays = (count: number, to = '2026-12-24') => {
  const days: string[] = [];
  for (let at = Date.parse(`${to}T00:00:00Z`); days.length < count; at -= 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) days.unshift(day.toISOString().slice(0, 10));
  }
  return days;
};
/** A flat run at 100, then the day's move. */
const moved = (percent: number, count = 280, to?: string) => {
  const dates = weekdays(count, to);
  return { dates, closes: dates.map((_, at) => (at === dates.length - 1 ? 100 + percent : 100)), lastDayFinished: true };
};

const row = (symbol: string, theme: string, score: number, several = false): SmallCapRow => ({ symbol, name: `${symbol} Works`, theme, score, sub: 'What it does', several });
const ROWS = [
  row('AAA', 'space-economy', 82, true),
  row('BBB', 'nuclear-uranium', 76),
  row('CCC', 'space-economy', 71),
  row('DDD', 'critical-minerals', 66, true),
  row('EEE', 'space-economy', 59),
  row('FFF', 'space-economy', 52),
  row('GGG', 'space-economy', 41),
];
const THEMES = [
  { slug: 'space-economy', label: 'Space' },
  { slug: 'critical-minerals', label: 'Critical minerals' },
  { slug: 'nuclear-uranium', label: 'Nuclear' },
  { slug: 'fusion-energy', label: 'Fusion' },
];
const CLOSES: ClosesBySymbol = { AAA: moved(1), BBB: moved(-6), CCC: moved(2), DDD: moved(0.04), EEE: moved(3), FFF: moved(4), GGG: moved(5) };
const skippedWednesday = { dates: ['2026-12-22', '2026-12-24'], closes: [100, 150], lastDayFinished: true };

const draw = async (scan?: string) => {
  const drawn = render(<SmallCapsList rows={ROWS} themes={THEMES} scan={scan} />);
  await act(async () => {});
  return drawn;
};
const names = () => Array.from(document.querySelectorAll('li a[href^="/small-caps/"]')).map((a) => a.getAttribute('href')!.split('/').pop());
const box = (name: string) => within(screen.getByRole('list', { name: 'Themes' })).getByRole('button', { name });
const said = () => document.body.textContent!.replace(/\u00a0/g, ' ');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T07:00:00Z'), toFake: ['Date'] });
  asked.length = 0;
  Object.assign(read, { closes: CLOSES, index: moved(0.3), wait: false });
  address.words = '';
  window.history.replaceState(null, '', '/small-caps');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the day', () => {
  it('keeps a dated close but leaves a two-session change out of the row, median, map and index', async () => {
    Object.assign(read, { index: skippedWednesday, closes: { ...CLOSES, AAA: skippedWednesday } });
    await draw();
    expect(said()).toContain('6 small companies, Thu 24 Dec');
    expect(said()).toContain('1 of 7 had no comparable move for that day.');
    expect(said()).not.toContain('S&P 500');
    expect(box('Space +3.5%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(names().at(-1)).toBe('AAA');
    const row = screen.getByText('AAA').closest('li')!;
    expect(row.textContent).toContain('US$150.00');
    expect(row.textContent).toContain('Thu');
    expect(row.textContent).not.toContain('+50.0% Thu');
  });

  it('avoids a misleading daily move in Findings and IPO tiles without hiding the return since listing', () => {
    const run = listingRun('AAA', '2026-12-22', skippedWednesday)!;
    expect(run.move).toBeCloseTo(50);
    expect(rowCloses(run, Date.now())?.price.sub).toBe('Thu');
    expect(lastCloseFigure(run)).toMatchObject({ value: 'US$150.00', lines: [] });
    expect(smallCapsDay({ AAA: run })).toBeNull();
  });

  it('recognises the different US and Australian first trading days after Christmas', () => {
    const closes = (symbol: string, last: string) => finishedCloses(symbol, { dates: ['2026-12-24', last], closes: [100, 101] });
    expect(smallCapsDay({ US: closes('AAA', '2026-12-28') })?.typical).toBeCloseTo(1);
    expect(smallCapsDay({ US: closes('AAA', '2026-12-29') })).toBeNull();
    expect(smallCapsDay({ 'AAA.AX': closes('AAA.AX', '2026-12-29') })?.typical).toBeCloseTo(1);
    expect(smallCapsDay({ 'AAA.AX': closes('AAA.AX', '2026-12-28') })).toBeNull();
  });

  it('keeps directly consecutive historic closes but does not guess about a missing date before the calendar starts', () => {
    const historic = (previous: string) => finishedCloses('AAA', { dates: [previous, '2020-01-08'], closes: [100, 103] });
    expect(smallCapsDay({ AAA: historic('2020-01-07') })?.typical).toBeCloseTo(3);
    expect(smallCapsDay({ AAA: historic('2020-01-06') })).toBeNull();
    expect(smallCapsDay({ AAA: historic('2020-01-08') })).toBeNull();
  });

  it('gives the middle move, how many rose and fell, and the index on the same day', async () => {
    await draw();
    const card = within(screen.getByRole('region', { name: 'The day, by theme' }));
    // -6, 0.04, 1, 2, 3, 4, 5: the middle is 2, and 0.04 prints as 0.0%, so it is flat.
    expect(card.getByText('7 small companies, Thu 24 Dec')).toBeTruthy();
    expect(card.getByText('+2.0%')).toBeTruthy();
    expect(card.getByText('5 up · 1 down · 1 flat')).toBeTruthy();
    expect(card.getByText('The typical (middle) move · S&P 500 +0.3%')).toBeTruthy();
    // One read for every name, not one a name or only the five on screen.
    expect(asked).toEqual(['AAA,BBB,CCC,DDD,EEE,FFF,GGG']);
  });

  it('leaves the index out when it was not read, and counts only the names with a close that day', async () => {
    // GGG last closed the day before, so it has no move on the day the rest share.
    Object.assign(read, { index: null, closes: { ...CLOSES, FFF: null, GGG: moved(9, 280, '2026-12-23') } });
    await draw();
    expect(screen.getByText('5 small companies, Thu 24 Dec')).toBeTruthy();
    expect(screen.getByText('The typical (middle) move')).toBeTruthy();
    expect(screen.getByText('2 of 7 had no close to read for that day.')).toBeTruthy();
    expect(said()).not.toContain('S&P 500');
    // Both keep their row, after every name that moved that day: one with its own day, one with no price.
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(names()).toEqual(['BBB', 'EEE', 'CCC', 'AAA', 'DDD', 'FFF', 'GGG']);
    expect(screen.getByText('Price not read').closest('li')!.textContent).toContain('FFF');
    expect(screen.getByText('+9.0% Wed').closest('li')!.textContent).toContain('GGG');
  });

  it('reads a day still trading as no close, and never mixes two days', () => {
    const open = (percent: number) => ({ ...moved(percent), lastDayFinished: false });
    const closes: ClosesByName = Object.fromEntries(Object.entries({ A: open(50), B: open(-50) }).map(([symbol, series]) => [symbol, finishedCloses(symbol, series)]));
    expect(smallCapsDay(closes)).toMatchObject({ day: '2026-12-23', typical: 0, flat: 2 });
    expect(smallCapsDay({})).toBeNull();
    expect(smallCapsDay({ A: { currency: 'USD', points: [{ date: '2026-12-24', value: 5 }] } })).toBeNull();
  });
});

describe('the map', () => {
  it('draws a box a theme with names, sized by its count and coloured by the average move', async () => {
    await draw();
    const boxes = within(screen.getByRole('list', { name: 'Themes' })).getAllByRole('button').map((each) => each.getAttribute('aria-label'));
    // Space: 1, 2, 3, 4 and 5 average 3. Fusion has no names, so it has no box.
    expect(boxes).toEqual(['Space +3.0%', 'Minerals 0.0%', 'Nuclear -6.0%']);
    expect(box('Space +3.0%').className).toMatch(/bg-positive(\s|$)/);
    expect(box('Nuclear -6.0%').className).toMatch(/bg-negative(\s|$)/);
    expect(screen.getByText('A bigger block holds more names, and colour is their average move')).toBeTruthy();
    // The boxes are the choices here, so there are no chips.
    expect(screen.queryByRole('group', { name: 'Theme' })).toBeNull();
  });

  it('says a theme was not read rather than giving it a move', async () => {
    read.closes = { ...CLOSES, BBB: null };
    await draw();
    expect(box('Nuclear Not read')).toBeTruthy();
  });

  it('chooses a theme on the same page, keeps it in the address, and moves the cursor to it and back', async () => {
    await draw();
    fireEvent.click(box('Space +3.0%'));
    expect(window.location.search).toBe('?theme=space-economy');
    expect(screen.queryByRole('list', { name: 'Themes' })).toBeNull();
    const chips = within(screen.getByRole('group', { name: 'Theme' }));
    expect(document.activeElement).toBe(chips.getByText('Space'));
    expect(names()).toEqual(['GGG', 'FFF', 'EEE', 'CCC', 'AAA']);
    // The box, its chip and its row say one word.
    expect(chips.getByText('Minerals')).toBeTruthy();
    fireEvent.click(chips.getByText('All themes'));
    expect(window.location.search).toBe('');
    expect(screen.queryByText('DDD Works · Critical minerals')).toBeNull();
    expect(document.activeElement).toBe(box('Space +3.0%'));
  });
});

describe('the names', () => {
  it('puts the biggest moves first, up or down, each with its close, its move and its line', async () => {
    await draw();
    expect(screen.getByRole('heading', { name: 'Moving most' })).toBeTruthy();
    expect(names()).toEqual(['BBB', 'GGG', 'FFF', 'EEE', 'CCC']);
    const first = screen.getByText('BBB').closest('li')!;
    expect(first.textContent).toContain('BBB Works · Nuclear');
    expect(first.textContent).toContain('US$94.00');
    expect(first.textContent).toContain('-6.0% Thu');
    expect(first.querySelector('[data-line="down"]')).toBeTruthy();
    expect(document.querySelectorAll('[data-line-room] svg')).toHaveLength(5);
    expect(document.querySelector('[data-lines-span]')!.textContent).toContain('30 days, -10% to +5%');
    // A move that prints as nought has no sign and no colour.
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(screen.getByText('0.0% Thu').className).not.toMatch(/positive|negative/);
    // No research score in a row, and never a price without its risk and its source.
    expect(first.textContent).not.toContain('76');
    expect(said()).toContain('can be hard to sell');
    expect(said()).toContain('Prices: Yahoo Finance · Lyra research, written June 2026');
  });

  it('gives the research order back on the switch, with what its scores are made of', async () => {
    await draw('the Thu 24 Dec scan');
    fireEvent.click(screen.getByRole('radio', { name: 'Research rank' }));
    expect(names()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    expect(said()).toContain('Only the price part of a score is from the Thu 24 Dec scan.');
    expect(window.location.search).toBe('?by=rank');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(window.location.search).toBe('?by=rank&all=1');
    expect(names()).toHaveLength(7);
  });

  it('opens on what the address holds, so Back from a name returns to the same list', async () => {
    address.words = 'by=rank&all=1';
    await draw();
    expect(names()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG']);
    cleanup();
    address.words = 'theme=several';
    await draw();
    expect(names()).toEqual(['AAA', 'DDD']);
    cleanup();
    // A theme the research does not have is every theme.
    address.words = 'theme=made-up';
    await draw();
    expect(screen.getByRole('heading', { name: 'Moving most' })).toBeTruthy();
  });

  it('keeps the room of the figures while they are read, and orders nothing before then', async () => {
    read.wait = true;
    await draw();
    expect(screen.getByRole('region', { name: 'The day, by theme' }).getAttribute('aria-busy')).toBe('true');
    expect(document.querySelectorAll('[data-row-reading]')).toHaveLength(5);
    expect(names()).toEqual([]);
    // The research order needs no price, so its names are there at once.
    fireEvent.click(screen.getByRole('radio', { name: 'Research rank' }));
    expect(names()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    expect(said()).not.toContain('Price not read');
  });

  it('keeps a lone closing price and its source without claiming a move or saying all prices failed', async () => {
    read.closes = { AAA: moved(1, 1) };
    await draw();
    expect(said()).toContain('US$101.00');
    expect(said()).toContain('Prices: Yahoo Finance');
    expect(said()).toContain('No daily moves to compare');
    expect(said()).not.toContain('without prices');
  });

  it('counts moves only for the requested companies and distinguishes the first close from a missing price', async () => {
    read.closes = { ...CLOSES, AAA: moved(1, 1), EXTRA: moved(30) };
    const { rerender } = await draw();
    expect(said()).toContain('6 small companies, Thu 24 Dec');
    expect(said()).toContain('1 of 7 had no comparable move for that day.');
    read.wait = true;
    rerender(<SmallCapsList rows={ROWS.slice(0, 3)} themes={THEMES} />);
    expect(said()).not.toContain('6 small companies, Thu 24 Dec');
    expect(said()).toContain('Reading the prices');
  });

  it('is in research order with no figure when a read held no close at all', async () => {
    read.closes = { AAA: null };
    await draw();
    expect(screen.getByText('Prices could not be read just now')).toBeTruthy();
    expect(names()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    expect(screen.queryByRole('region', { name: 'The day, by theme' })).toBeNull();
  });

  it('reads the prices again when asked, and keeps the reader on the page', async () => {
    const all = read.closes;
    read.closes = null;
    await draw();
    const before = asked.length;
    read.closes = all;
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again to read the prices' })));
    expect(asked).toHaveLength(before + 1);
    expect(screen.queryByText('Prices could not be read just now')).toBeNull();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('one theme', () => {
  it('draws the plain average of its names against the index, over a week, a month or a year', async () => {
    address.words = 'theme=space-economy';
    await draw();
    const card = within(screen.getByRole('region', { name: 'Space, the day' }));
    expect(card.getByText('Space, Thu 24 Dec')).toBeTruthy();
    expect(card.getByText('5 of 5 up')).toBeTruthy();
    expect(card.getByRole('img', { name: 'The average of 5 Space names over a month: +3.0%, against +0.3% for the S&P 500' })).toBeTruthy();
    // Neither side is shaded: the colour here is for the day's move only.
    expect(document.querySelector('[data-wash]')).toBeNull();
    fireEvent.click(card.getByRole('radio', { name: '1Y' }));
    expect(card.getByRole('img', { name: /over a year: \+3\.0%/ })).toBeTruthy();
    // A year reaches back before the names were chosen, and the card says so. A month does not.
    expect(card.getByText('This research was written in June 2026.')).toBeTruthy();
    expect(card.getByText('The line before then was already known.')).toBeTruthy();
    fireEvent.click(card.getByRole('radio', { name: '1M' }));
    expect(card.queryByText('The line before then was already known.')).toBeNull();
    fireEvent.click(card.getByRole('radio', { name: '1Y' }));
    expect(card.queryByRole('radio', { name: '3M' })).toBeNull();
  });

  it('has no line under five names with closes', async () => {
    read.closes = { ...CLOSES, GGG: null };
    address.words = 'theme=space-economy';
    await draw();
    const card = within(screen.getByRole('region', { name: 'Space, the day' }));
    expect(card.queryByRole('img')).toBeNull();
    expect(card.queryByRole('radiogroup')).toBeNull();
    expect(card.getByText('Average move of the 4 with comparable closes, from 5 names')).toBeTruthy();
  });

  it('leaves a company listed part-way through out of the line, and never averages fewer names on some days', () => {
    const closes: ClosesByName = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((symbol, at) => [symbol, finishedCloses(symbol, moved(at + 1))]));
    const young = finishedCloses('F', moved(90, 60));
    const all = { ...closes, F: young };
    const symbols = Object.keys(all);
    expect(averageLine(symbols, all, null, '2026-12-24', 366)).toMatchObject({ names: 5, index: null });
    expect(averageLine(symbols, all, null, '2026-12-24', 366)!.own.at(-1)).toBeCloseTo(3);
    expect(averageLine(symbols, all, null, '2026-12-24', 30)!.names).toBe(6);
    expect(averageLine(symbols.slice(0, 4), all, null, '2026-12-24', 30)).toBeNull();
    // A day one of them has no close on is no day of the line.
    const gap = { ...closes, A: { ...closes.A!, points: closes.A!.points.filter((point) => point.date !== '2026-12-16') } };
    const line = averageLine(Object.keys(closes), gap, moved(1), '2026-12-24', 30)!;
    expect(line.dates).not.toContain('2026-12-16');
    expect(line.index).toHaveLength(line.dates.length);
  });
});

describe('the price of an opened name', () => {
  const open = async (stored?: { close: number; currency: string; day: string }) => {
    render(<SmallCapPrice symbol="AAA" stored={stored} />);
    await act(async () => {});
    return said();
  };

  it('keeps the source and day without calling a missing prior session a daily move', async () => {
    read.closes = { AAA: skippedWednesday };
    const page = await open();
    expect(page).toContain('US$150.00Thu 24 Dec');
    expect(page).toContain('Daily closes: Yahoo Finance');
    expect(page).not.toContain('+50.0%');
  });

  it('is the last close with the move in money and percent, its month as a line, and the risk', async () => {
    const page = await open();
    expect(page).toContain('Last closeUS$101.00+US$1.00 (+1.0%)Thu 24 Dec · 30-day line');
    expect(document.querySelector('[data-line="up"]')).toBeTruthy();
    expect(page).toContain('Daily closes: Yahoo Finance');
    expect(page).toContain('can be hard to sell');
  });

  it('gives a day with no change no sign', async () => {
    read.closes = { AAA: moved(0) };
    expect(await open()).toContain('Last closeUS$100.00US$0.00 (0.0%)Thu 24 Dec');
  });

  it('is the stored close, with no move and no line, when the closes are not read or are older', async () => {
    read.closes = null;
    expect(await open({ close: 4.21, currency: 'USD', day: '2026-12-24' })).toContain('US$4.21Thu 24 Dec');
    expect(document.querySelector('svg')).toBeNull();
    cleanup();
    read.closes = CLOSES;
    expect(await open({ close: 4.21, currency: 'USD', day: '2026-12-25' })).toContain('US$4.21Fri 25 Dec');
  });

  it('says the price is unavailable when there is neither', async () => {
    read.closes = { AAA: null };
    const page = await open();
    expect(page).toContain('Data unavailable');
    expect(page).not.toMatch(/US\$|hard to sell/);
  });
});
