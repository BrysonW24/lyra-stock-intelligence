// @vitest-environment jsdom
/** Smart Money as explore-smart-money-v3.html draws it: when each event surfaced on a line, a price and a 30-day line on each name, one event opened over its price. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';

const { asked, read } = vi.hoisted(() => ({ asked: [] as string[], read: { closes: null as unknown } }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string) => {
    asked.push(key);
    return Promise.resolve(read.closes);
  },
}));

import { SmartMoneyCard } from '@/components/SmartMoneyCard';
import type { Backer, SmartMoneyItem } from '@/lib/smart-money';

/** Every weekday up to Wed 23 Dec 2026, oldest first. */
const weekdays = (count: number) => {
  const days: string[] = [];
  for (let at = Date.parse('2026-12-23T00:00:00Z'); days.length < count; at -= 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) days.unshift(day.toISOString().slice(0, 10));
  }
  return days;
};
/** Rising or falling a step a day to its last close. */
const closes = (last: number, step: number) => {
  const dates = weekdays(60);
  return { dates, closes: dates.map((_, at) => last - (dates.length - 1 - at) * step), lastDayFinished: true };
};
const event = (ticker: string, backer: Backer, date: string, patch: Partial<SmartMoneyItem> = {}): SmartMoneyItem => ({
  ticker, company: `${ticker} Works`, backer, backerName: backer === 'government' ? 'Space agency' : 'A big tech company', catalyst: `${ticker} deal`, date,
  source: 'Example Newswire', url: `https://example.com/${ticker}`, headline: `${ticker} signs a deal`, ...patch,
});
const ITEMS = [
  event('AAA', 'government', '2026-12-13T21:00:00Z'),
  event('BBB', 'big-tech', '2026-12-18T21:00:00Z'),
  event('CCC', 'government', '2026-12-22T21:00:00Z'),
];
const CLOSES: ClosesBySymbol = { AAA: closes(62.4, 0.5), BBB: closes(118.2, -0.5) };
/** Sunday 13 Dec 9pm to Wed 23 Dec 9pm in UTC: ten days, from Mon 14 to Thu 24 Dec in Sydney. */
const READ = { readFrom: '2026-12-13T21:00:00Z', readAt: '2026-12-23T21:00:00Z' };

const draw = async (props: Partial<Parameters<typeof SmartMoneyCard>[0]> = {}) => {
  const drawn = render(<SmartMoneyCard live items={ITEMS} priced={['AAA', 'BBB']} {...READ} {...props} />);
  await act(async () => {});
  return drawn;
};
const list = () => document.querySelector('ul[aria-label="Backing events"]') as HTMLElement;
const rowOf = (ticker: string) => within(list()).getByText(ticker).closest('li') as HTMLElement;
const dots = () => [...document.querySelectorAll<HTMLElement>('[data-date-dot]')].map((dot) => [dot.dataset.dateDot, dot.style.left, dot.className.match(/bg-series-\d/)?.[0]]);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T02:00:00Z'), toFake: ['Date'] });
  asked.length = 0;
  read.closes = CLOSES;
  window.history.replaceState(null, '', '/smart-money');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('when each event surfaced', () => {
  it('puts a dot an event on its true place, in its backer\'s colour, with a count for each kind', async () => {
    await draw();
    expect(dots()).toEqual([['CCC', '90%', 'bg-series-1'], ['BBB', '50%', 'bg-series-2'], ['AAA', '0%', 'bg-series-1']]);
    expect(within(screen.getByRole('list', { name: 'Backing events by who backs them' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Government2', 'Big tech1']);
    // The days it read, and no more: Lyra keeps no month of events to draw.
    expect(screen.getByRole('img', { name: 'Headlines from 14 Dec to 24 Dec: CCC 23 Dec, BBB 19 Dec, AAA 14 Dec' })).toBeTruthy();
    for (const day of ['14 Dec', '19 Dec', '24 Dec']) expect(screen.getAllByText(day).length, day).toBeGreaterThan(0);
    expect(screen.getByText('Backing events').parentElement!.textContent).not.toContain('30 days');
  });

  it('never gives a backer the green that means a price is up', async () => {
    await draw({ items: [event('AAA', 'big-ai', '2026-12-18T21:00:00Z')] });
    expect(dots()).toEqual([['AAA', '50%', 'bg-series-5']]);
    expect(rowOf('AAA').querySelector('[data-series-dot]')!.className).toContain('bg-series-5');
  });

  it('names clock times where the whole read is one day', async () => {
    await draw({ items: [event('AAA', 'government', '2026-12-23T19:00:00Z')], readFrom: '2026-12-23T18:00:00Z', readAt: '2026-12-23T20:30:00Z' });
    expect(screen.getByRole('img', { name: 'Headlines from 5am to 7:30am on 24 Dec: AAA 24 Dec' })).toBeTruthy();
    expect(dots()).toEqual([['AAA', '40%', 'bg-series-1']]);
  });

  it('keeps the empty line where a read found none', async () => {
    await draw({ items: [] });
    expect(screen.getByRole('img', { name: 'Headlines from 14 Dec to 24 Dec, with no backing event' })).toBeTruthy();
    expect(dots()).toEqual([]);
    expect(screen.getByText('Nothing found')).toBeTruthy();
    expect(asked).toEqual([]);
  });

  it('draws no line for made-up events', async () => {
    render(<SmartMoneyCard />);
    expect(dots()).toEqual([]);
  });
});

describe('each event', () => {
  it('has the last close, that day\'s move and a 30-day line, with what happened in its backer\'s colour', async () => {
    await draw();
    expect(rowOf('AAA').textContent).toContain('Space agency');
    expect(rowOf('AAA').textContent).toContain('US$62.40');
    expect(rowOf('AAA').textContent).toMatch(/\+0\.8% Wed/);
    expect(rowOf('AAA').querySelector('[data-line="up"]')).toBeTruthy();
    expect(rowOf('BBB').querySelector('[data-line="down"]')).toBeTruthy();
    expect(rowOf('AAA').querySelector('[data-series-dot]')!.className).toContain('bg-series-1');
    expect(rowOf('BBB').querySelector('[data-series-dot]')!.className).toContain('bg-series-2');
    expect(document.querySelector('[data-price-source]')!.textContent).toBe('Daily closes: Yahoo Finance, to Wed 23 Dec');
  });

  it('asks for no price where the company is not confirmed, and none for an example', async () => {
    await draw();
    expect(asked).toEqual(['AAA,BBB']);
    expect(rowOf('CCC').textContent).not.toMatch(/US\$|%/);
    cleanup();
    asked.length = 0;
    render(<SmartMoneyCard items={ITEMS} priced={['AAA']} />);
    expect(asked).toEqual([]);
    expect(document.querySelector('[data-line-room]')).toBeNull();
  });

  it('keeps every event where no price could be read, and says so once', async () => {
    read.closes = null;
    await draw();
    expect(within(list()).getAllByRole('listitem').filter((row) => row.parentElement === list())).toHaveLength(3);
    expect(list().textContent).not.toMatch(/US\$|%|not read/);
    expect(document.querySelector('[data-price-source]')!.textContent).toBe('The prices could not be read just now.');
  });

  it('keeps the prices and lines it has when more names fail, and says some could not be read', async () => {
    const { rerender } = await draw();
    read.closes = null;
    rerender(<SmartMoneyCard live items={[...ITEMS, event('DDD', 'government', '2026-12-14T21:00:00Z')]} priced={['AAA', 'BBB', 'DDD']} {...READ} />);
    await act(async () => {});
    expect(asked).toEqual(['AAA,BBB', 'DDD']);
    expect(rowOf('AAA').textContent).toContain('US$62.40');
    expect(rowOf('AAA').querySelector('[data-line-room]')).toBeTruthy();
    expect(document.querySelector('[data-price-source]')!.textContent).toBe('Daily closes: Yahoo Finance, to Wed 23 Dec');
    expect(screen.getByText('Some prices could not be read just now.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
  });

  it('keeps both lines of a price while it is read, then says which name has none', async () => {
    read.closes = { AAA: CLOSES.AAA };
    render(<SmartMoneyCard live items={ITEMS} priced={['AAA', 'BBB']} {...READ} />);
    const figures = (ticker: string) => [...rowOf(ticker).querySelectorAll('.text-right .block')].map((line) => line.textContent);
    expect([figures('AAA'), figures('BBB'), figures('CCC')]).toEqual([['\u00a0', '\u00a0'], ['\u00a0', '\u00a0'], []]);
    await act(async () => {});
    expect(figures('AAA')).toEqual(['US$62.40', '+0.8% Wed']);
    expect(figures('BBB')).toEqual(['', 'Price not read']);
    expect(figures('CCC')).toEqual([]);
  });
});

describe('an event opened', () => {
  it('leads with the price, marked on the first close after the headline', async () => {
    await draw();
    fireEvent.click(within(list()).getByText('BBB deal'));
    await act(async () => {});
    const sheet = document.querySelector('[role="dialog"]') as HTMLElement;
    const text = sheet.textContent!;
    // A way back at the top, as the drawing has it, and no Close.
    expect(sheet.querySelector('button[aria-label="Back"]')).toBeTruthy();
    expect(sheet.querySelector('button[aria-label="Close"]')).toBeNull();
    expect(text.indexOf('US$118.20')).toBeLessThan(text.indexOf('Backer'));
    // 9pm on Fri 18 Dec in UTC is 4pm in New York, the close, so Monday's is the first after it. In Sydney it is Sat 19 Dec.
    expect(sheet.querySelector('[data-pin-label]')!.textContent).toBe('19 DecSurfaced');
    // The month has 23 closes, from Mon 23 Nov, and Mon 21 Dec is the 21st of them.
    expect(sheet.querySelector<HTMLElement>('[data-event]')!.style.left).toBe('90.91%');
    expect(window.location.search).toMatch(/^\?event=BBB-/);
  });

  it('marks the market\'s own day, not Sydney\'s, for a headline while New York is trading', async () => {
    // 10am on Tue 15 Dec in New York, 2am on Wed 16 Dec in Sydney: Tuesday's close is the 17th of 23.
    await draw({ items: [event('BBB', 'big-tech', '2026-12-15T15:00:00Z')] });
    fireEvent.click(within(list()).getByText('BBB deal'));
    await act(async () => {});
    expect(document.querySelector('[data-pin-label]')!.textContent).toBe('16 DecSurfaced');
    expect(document.querySelector<HTMLElement>('[data-event]')!.style.left).toBe('72.73%');
  });

  it('opens the row tapped where one headline names two backers of a kind, and again from its address', async () => {
    const both = [
      event('AAA', 'government', '2026-12-18T21:00:00Z', { backerName: 'Space agency' }),
      event('AAA', 'government', '2026-12-18T21:00:00Z', { backerName: 'Energy agency' }),
    ];
    const sheet = () => document.querySelector('[role="dialog"]')!.textContent;
    const at = `?event=AAA-${Date.parse('2026-12-18T21:00:00Z') / 1000}-government`;
    for (const [name, other, address] of [['Space agency', 'Energy agency', at], ['Energy agency', 'Space agency', `${at}-2`]] as const) {
      await draw({ items: both });
      fireEvent.click(within(list()).getByText(name));
      await act(async () => {});
      expect(sheet()).toContain(name);
      expect(sheet()).not.toContain(other);
      expect(window.location.search).toBe(address);
      cleanup();
      await draw({ items: both });
      expect(sheet()).toContain(name);
      expect(sheet()).not.toContain(other);
      cleanup();
      window.history.replaceState(null, '', '/smart-money');
    }
  });

  it('has no price card where the company is not confirmed', async () => {
    await draw();
    fireEvent.click(within(list()).getByText('CCC deal'));
    await act(async () => {});
    // Found without a role query, which jsdom cannot answer once a sheet is open.
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('CCC Works');
    expect(document.querySelector('section[aria-label="Price"]')).toBeNull();
    expect(asked).toEqual(['AAA,BBB']);
  });
});

describe('on a laptop', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })));

  it('opens beside the list, marks its row, and closing it puts the cursor back', async () => {
    await draw();
    fireEvent.click(within(list()).getByText('AAA deal'));
    const opened = screen.getByRole('region', { name: 'AAA opened' });
    expect(document.activeElement).toBe(opened);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(opened.textContent).toContain('AAA Works');
    expect(within(opened).getByText('Open the headline').closest('a')!.getAttribute('href')).toBe('https://example.com/AAA');
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('region', { name: 'AAA opened' })).toBeNull();
    expect(rowOf('AAA').contains(document.activeElement)).toBe(true);
  });

  it('opens the event the address names, and nothing for one that is gone', async () => {
    window.history.replaceState(null, '', `/smart-money?event=AAA-${Date.parse('2026-12-13T21:00:00Z') / 1000}-government`);
    await draw();
    expect(screen.getByRole('region', { name: 'AAA opened' })).toBeTruthy();
    cleanup();
    window.history.replaceState(null, '', '/smart-money?event=OLD-1-government');
    await draw();
    expect(screen.queryByRole('region', { name: /opened$/ })).toBeNull();
  });
});
