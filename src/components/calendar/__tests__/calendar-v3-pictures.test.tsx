// @vitest-environment jsdom
/**
 * The Calendar as explore-calendar-v3.html draws it: the week as a dot a kind with what each colour means, a price and a
 * 30-day line on each company, an opened date on a line from today, and a month whose days show their dates under it.
 * Every company and price is made up, and today is fixed at Mon 14 Dec 2026.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

import { CalendarView } from '@/components/calendar/CalendarView';
import type { CalendarEvent } from '@/lib/calendar';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow } from '@/types/scanner';

const TODAY = '2026-12-14';
const ADBX: CalendarEvent = { id: 'e1', date: '2026-12-15', type: 'earnings', ticker: 'ADBX', title: 'ADBX Earnings', importance: 'high' };
const INFLATION: CalendarEvent = { id: 'm1', date: '2026-12-15', type: 'macro', ticker: null, title: 'US inflation, November', importance: 'high' };
const KSLX: CalendarEvent = { id: 'e2', date: '2026-12-16', type: 'earnings', ticker: 'KSLX', title: 'KSLX Earnings', importance: 'medium' };
const OPTIONS: CalendarEvent = { id: 'o1', date: '2026-12-18', type: 'options_expiry', ticker: null, title: 'Monthly options expiry', importance: 'low' };
const LISTING: CalendarEvent = { id: 'i1', date: '2026-12-22', type: 'ipo', ticker: 'NEWX', title: 'Newline IPO (NEWX)', importance: 'medium' };
const EVENTS = [ADBX, INFLATION, KSLX, OPTIONS, LISTING];
const NAMES = { ADBX: { company: 'Adbex Works', group: 'Software' }, KSLX: { company: 'Kestrel Launch' } };

/** The scan's own row for ADBX, its last session Fri 11 Dec. The scan does not hold KSLX. */
const scanned: SignalRow = {
  ...demoDashboardData.signals[0]!, symbol: 'ADBX', companyName: 'Adbex Works', close: 342.1, priceChange1d: -0.42, priceDay: '2026-12-11', priceFinal: true,
  sample: false, scoredOn: 'daily', scoredDay: '2026-12-11', lastUpdated: '2026-12-11T22:05:00Z',
};
/** Weekday closes to Fri 11 Dec 2026, oldest first, each 0.1 over the one before: the last is 105.90. */
function weekdays(count = 60) {
  const dates: string[] = [];
  for (let at = Date.parse('2026-12-11T00:00:00Z'); dates.length < count; at -= 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) dates.unshift(day.toISOString().slice(0, 10));
  }
  return { dates, closes: dates.map((_, at) => 100 + at / 10), lastDayFinished: true };
}
const LINES = Promise.resolve({ ADBX: { closes: [350, 345, 342.1], to: '2026-12-11' } });

const draw = async (props: Partial<Parameters<typeof CalendarView>[0]> = {}) => {
  const drawn = render(<CalendarView signals={[scanned]} names={NAMES} events={EVENTS} source="live" todayIso={TODAY} lines={LINES} zone="Australia/Sydney" {...props} />);
  await act(async () => {});
  return drawn;
};
const words = (el: Element) => el.textContent!.replace(/\s+/g, ' ');
const rowOf = (symbol: string) => screen.getByText(symbol, { selector: '.truncate' }).closest('li') as HTMLElement;
const dotsIn = (el: Element) => [...el.querySelectorAll('[data-series-dot]')].map((dot) => dot.className.match(/bg-series-\d/)?.[0]);
const day = (name: string) => screen.getByRole('button', { name });
const keys = () => within(screen.getByRole('list', { name: 'What each dot means' })).getAllByRole('listitem').map((key) => key.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T01:00:00Z'), toFake: ['Date'] });
  closesRead.mockReset();
  closesRead.mockResolvedValue({ KSLX: weekdays() });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the week', () => {
  it('has a dot a kind under each day, and says what each colour means', async () => {
    await draw();
    expect(dotsIn(day('Tue 15 Dec, Earnings, Economy'))).toEqual(['bg-series-1', 'bg-series-2']);
    expect(dotsIn(day('Wed 16 Dec, Earnings'))).toEqual(['bg-series-1']);
    expect(dotsIn(day('Fri 18 Dec, Options'))).toEqual(['bg-series-4']);
    expect(dotsIn(day('Mon 14 Dec'))).toEqual([]);
    expect(keys()).toEqual(['Earnings', 'Economy', 'Options', 'Listing']);
    // A kind with nothing on show has no key.
    fireEvent.click(screen.getByRole('button', { name: 'Economy' }));
    expect(keys()).toEqual(['Economy']);
  });

  it('gives a conference and an investor day the grey, each with its own key, and never uses the green of a price that is up', async () => {
    const other = (id: string, type: CalendarEvent['type']): CalendarEvent => ({ id, date: '2026-12-17', type, ticker: 'ADBX', title: `Adbex ${id}`, importance: 'low' });
    await draw({ events: [...EVENTS, other('forum', 'conference'), other('day', 'investor_day'), other('launch', 'product_launch')] });
    const dots = [...day('Thu 17 Dec, Conference, Launch, Investor day').querySelectorAll('[data-series-dot]')].map((dot) => dot.className.match(/bg-(?:series-\d|ink-3)/)?.[0]);
    expect(dots).toEqual(['bg-ink-3', 'bg-series-7', 'bg-ink-3']);
    expect(keys()).toEqual(['Earnings', 'Economy', 'Conference', 'Launch', 'Investor day', 'Options', 'Listing']);
    expect(document.querySelector('.bg-series-3')).toBeNull();
  });

  it('rounds today, then the day chosen', async () => {
    await draw();
    const tinted = (name: string, number: string) => within(day(name)).getByText(number).className.includes('bg-blue-tint');
    expect([tinted('Mon 14 Dec', '14'), tinted('Tue 15 Dec, Earnings, Economy', '15')]).toEqual([true, false]);
    fireEvent.click(day('Tue 15 Dec, Earnings, Economy'));
    expect([tinted('Mon 14 Dec', '14'), tinted('Tue 15 Dec, Earnings, Economy', '15')]).toEqual([false, true]);
  });
});

describe('a company\'s date', () => {
  it('has its price, the day\'s move and a 30-day line: from the scan, or from its closes where the scan has none', async () => {
    const { container } = await draw();
    expect(words(rowOf('ADBX'))).toBe('ADBXEarnings · Adbex WorksUS$342.10-0.4% Fri');
    expect(rowOf('ADBX').querySelector('[data-line="down"]')).toBeTruthy();
    expect(dotsIn(rowOf('ADBX'))).toEqual(['bg-series-1']);
    expect(words(rowOf('KSLX'))).toBe('KSLXEarnings · Kestrel LaunchUS$105.90+0.1% Fri');
    expect(rowOf('KSLX').querySelector('[data-line="up"]')).toBeTruthy();
    expect(closesRead.mock.calls).toEqual([['KSLX', '1y']]);
    // What the lines show is said once for every card, and the prices have their source.
    expect(container.querySelectorAll('[data-lines-span]')).toHaveLength(1);
    expect(container.querySelector('[data-lines-span]')!.textContent).toMatch(/^Lines show 30 days, /);
    expect(words(container)).toContain('Prices: Yahoo Finance · How it works');
  });

  it('has no price before a listing\'s first day, and none is asked for', async () => {
    await draw({ events: [LISTING] });
    expect(words(rowOf('NEWX'))).toBe('NEWXListing · Newline');
    expect(rowOf('NEWX').querySelector('[data-line-room]')).toBeNull();
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('keeps the room of a price still being read, and names no source for it', async () => {
    closesRead.mockReturnValue(new Promise(() => {}));
    const { container } = await draw({ events: [KSLX], signals: [], lines: undefined });
    expect([...rowOf('KSLX').querySelectorAll('.text-right > span')].map((line) => line.textContent)).toEqual(['\u00a0', '\u00a0']);
    expect(rowOf('KSLX').querySelector('[data-line-room]')).toBeTruthy();
    expect(words(container)).not.toContain('Yahoo');
    fireEvent.click(rowOf('KSLX').querySelector('button')!);
    expect(words(document.querySelector('[role="dialog"]')!)).not.toContain('Yahoo');
  });

  it('says a price was not read, or that none could be, and keeps the date', async () => {
    closesRead.mockResolvedValue({});
    await draw({ events: [KSLX], signals: [], lines: undefined });
    expect(words(rowOf('KSLX'))).toContain('Price not read');
    cleanup();
    closesRead.mockResolvedValue(null);
    const { container } = await draw({ events: [KSLX], signals: [], lines: undefined });
    expect(words(rowOf('KSLX'))).toBe('KSLXEarnings · Kestrel Launch');
    expect(screen.getByText('The prices could not be read just now.')).toBeTruthy();
    expect(words(container)).not.toContain('Yahoo');
  });

  it('says where the rest of the prices are when there are more names than one read holds, and a chosen day reads its own', async () => {
    closesRead.mockImplementation(async (key: string) => Object.fromEntries(key.split(',').map((symbol) => [symbol, weekdays()])));
    const many = Array.from({ length: 30 }, (_, at): CalendarEvent => ({ id: `q${at}`, date: '2026-12-15', type: 'earnings', ticker: `Q${10 + at}`, title: `Q${10 + at} Earnings`, importance: 'low' }));
    const names = { ...NAMES, ...Object.fromEntries(many.map(({ ticker }) => [ticker!, { company: `Company ${ticker}` }])) };
    await draw({ events: [...many, KSLX], signals: [], names, lines: undefined });
    const rest = 'Choose a day to see the rest of its prices.';
    expect(words(rowOf('Q39'))).toContain('US$105.90');
    expect(words(rowOf('KSLX'))).toBe('KSLXEarnings · Kestrel Launch');
    expect(screen.getAllByText(rest)).toHaveLength(1);
    fireEvent.click(day('Wed 16 Dec, Earnings'));
    await act(async () => {});
    expect(words(rowOf('KSLX'))).toContain('US$105.90');
    expect(screen.queryByText(rest)).toBeNull();
    // Back on every date, nothing is left to read.
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await act(async () => {});
    expect(words(rowOf('KSLX'))).toContain('US$105.90');
    expect(screen.queryByText(rest)).toBeNull();
    expect(closesRead.mock.calls.map(([key]) => (key as string).split(',').length)).toEqual([30, 1]);
  });

  it('asks for no price for a made-up date', async () => {
    const { container } = await draw({ source: 'sample', signals: [], lines: undefined });
    expect(closesRead).not.toHaveBeenCalled();
    expect(container.querySelector('[data-lines-span]')).toBeNull();
    expect(words(container)).not.toContain('Yahoo');
  });
});

describe('a date opened', () => {
  const opened = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const line = () => [...opened().querySelectorAll<HTMLElement>('[data-date-dot]')].map((dot) => [dot.dataset.dateDot, dot.style.left]);

  it('leads with how near it is, on a line from today, then its price', async () => {
    await draw();
    fireEvent.click(rowOf('ADBX').querySelector('button')!);
    const text = words(opened());
    expect(text).toMatch(/Adbex Works reports ?Tomorrow ?Tue 15 Dec/);
    expect(line()).toEqual([['Today', '0%'], ['Adbex Works earnings', '16.7%']]);
    for (const name of ['Today', 'Tue 15', 'Sun 20']) expect(within(opened()).getByText(name)).toBeTruthy();
    expect(text.indexOf('US$342.10')).toBeGreaterThan(text.indexOf('Tomorrow'));
    // The words about the line, and the line, both go on a phone too narrow for it.
    const span = within(opened()).getByText('Line shows 30 days');
    expect(span.closest('section')!.parentElement!.className).toContain('max-[359px]:[&>section>p]:hidden');
    expect(opened().querySelector('[data-line-room]')!.className).toContain('max-[359px]:hidden');
    expect(text).toContain('Prices: Yahoo Finance · How it works');
  });

  it('takes a longer line for a later date, and none for one that is today', async () => {
    await draw({ events: [{ ...ADBX, date: '2026-12-22' }] });
    fireEvent.click(rowOf('ADBX').querySelector('button')!);
    expect(line()).toEqual([['Today', '0%'], ['Adbex Works earnings', '61.5%']]);
    for (const name of ['22 Dec', '27 Dec']) expect(within(opened()).getByText(name)).toBeTruthy();
    cleanup();
    // Near the end of the line there is room for one of the two names on a small phone: the date's own.
    await draw({ events: [{ ...ADBX, date: '2026-12-24' }] });
    fireEvent.click(rowOf('ADBX').querySelector('button')!);
    expect(line()).toEqual([['Today', '0%'], ['Adbex Works earnings', '76.9%']]);
    expect(within(opened()).getByText('24 Dec')).toBeTruthy();
    expect(within(opened()).queryByText('27 Dec')).toBeNull();
    cleanup();
    await draw({ events: [{ ...ADBX, date: TODAY }] });
    fireEvent.click(rowOf('ADBX').querySelector('button')!);
    expect(words(opened())).toMatch(/Adbex Works reports ?Today ?Mon 14 Dec/);
    expect(line()).toEqual([]);
  });
});

describe('the month on a phone', () => {
  it('shows a tapped day\'s dates under the month, and has a way back to the week', async () => {
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: 'Month view' }));
    const month = screen.getByRole('table');
    fireEvent.click(within(month).getByRole('button', { name: 'Tue 15 Dec, Earnings, Economy' }));
    expect(screen.getByRole('region', { name: 'Tue 15 Dec' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Wed 16 Dec' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all dates' }));
    expect(screen.getByRole('region', { name: 'Wed 16 Dec' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the week view' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('group', { name: 'Weeks with upcoming events' })).toBeTruthy();
  });
});
