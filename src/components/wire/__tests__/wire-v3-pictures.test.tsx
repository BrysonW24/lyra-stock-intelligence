// @vitest-environment jsdom
/**
 * The pictures explore-wire-v3.html adds to Latest news: what is new today split by kind, each company's price on its row,
 * and the score at each close up to a change that was opened, over the list on a phone and beside it on a laptop.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import type { WirePrice } from '@/components/wire/WireRow';
import type { FeedItem } from '@/lib/feed';
import type { ScoreDay } from '@/lib/live-signals';
import type { SignalChangeRead } from '@/types/scanner';

const TODAY = { zone: 'Australia/Sydney', todayIso: '2026-12-24' };
const read = (over: Partial<SignalChangeRead> = {}): SignalChangeRead => ({ score: 88, was: 82, basis: 'scan', status: 'strong_setup', wasStatus: 'watchlist_setup', momentum: 'Momentum turning up', ...over });
const signal = (ticker: string, over: Partial<FeedItem> = {}): FeedItem => ({ id: `sig-${ticker}`, kind: 'signal', tone: 'pos', ticker, text: 'moved', time: '2026-12-23T22:05:00Z', source: 'Signal engine', read: read(), ...over });
/** 7:40am on 24 Dec in Sydney, unless told otherwise. */
const news = (id: string, over: Partial<FeedItem> = {}): FeedItem => ({ id, kind: 'news', tone: 'neutral', text: `Headline ${id}`, time: '2026-12-23T20:40:00Z', source: 'Example Newswire', url: `https://example.com/${id}`, ...over });
const dated = (ticker: string): FeedItem => ({ id: `evt-${ticker}`, kind: 'event', tone: 'neutral', ticker, text: `${ticker} Earnings`, time: '2026-12-24T00:00:00Z', source: 'Calendar', event: { id: ticker, date: '2026-12-24', type: 'earnings', ticker, title: `${ticker} Earnings`, importance: 'medium' } });
const PRICES: Record<string, WirePrice> = {
  NVDA: { value: 'US$182.40', sub: '+1.2% today', tone: 'up' },
  ADBE: { value: 'US$418.20', sub: '-0.6% today', tone: 'down' },
};

let answer: (days: ScoreDay[] | null) => void;
let asked: Array<{ url: string; body: string }>;
beforeEach(() => {
  asked = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: { body?: string }) => {
    if (url !== '/api/signals/history') return new Promise(() => undefined);
    asked.push({ url, body: init?.body ?? '' });
    return new Promise((resolve) => {
      answer = (days) => resolve({ ok: days !== null, json: async () => ({ days }) });
    });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wide = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('1280'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const words = (el: Element | null) => el!.textContent!.replace(/\s+/g, ' ').trim();
const card = () => screen.getByRole('region', { name: 'New today' });
const keys = () => within(within(card()).getByRole('list', { name: 'By kind' })).getAllByRole('listitem').map(words);

describe('what is new today', () => {
  const items = [signal('NVDA'), news('a', { ticker: 'RKLB' }), news('b'), dated('ADBE'), news('old', { time: '2026-12-22T20:40:00Z' })];

  it('counts the rows of today by kind, and how many are on the names in the book', () => {
    render(<LiveWire items={items} book={{ mode: 'account', symbols: ['NVDA', 'ADBE', 'MSFT'] }} {...TODAY} />);
    expect(words(card())).toContain('New today, Thu 24 Dec');
    expect(words(card())).toContain('42 on your names');
    expect(keys()).toEqual(['Signals1', 'News2', 'Events1']);
    const bar = within(card()).getByRole('img', { name: 'Signals 1, News 2, Events 1' });
    expect([...bar.querySelectorAll<HTMLElement>('[data-part]')].map((part) => [part.dataset.part, part.style.flexGrow])).toEqual([['Signals', '1'], ['News', '2'], ['Events', '1']]);
  });

  it('does not move when the switch or the chips do', () => {
    render(<LiveWire items={items} book={{ mode: 'account', symbols: ['NVDA'] }} {...TODAY} />);
    const before = words(card());
    fireEvent.click(screen.getByRole('radio', { name: 'News' }));
    fireEvent.click(screen.getByRole('button', { name: 'My names' }));
    expect(words(card())).toBe(before);
  });

  it('gives each kind one colour, on the bar and on its rows, and never the green of a rise', () => {
    render(<LiveWire items={items.filter(({ id }) => id !== 'a')} {...TODAY} />);
    const colour = (el: Element | null) => /bg-series-\d/.exec(el!.className)?.[0];
    const day = screen.getByRole('region', { name: 'Today' });
    const rows = [within(day).getByRole('button', { name: /^NVDA/ }), within(day).getByRole('link', { name: /Headline b/ }), within(day).getByRole('button', { name: /^ADBE/ })];
    const onRows = rows.map((row) => colour(row.querySelector('[data-series-dot]')));
    expect(onRows).toEqual([...card().querySelectorAll('[data-part]')].map(colour));
    expect(new Set(onRows).size).toBe(3);
    expect(onRows).not.toContain('bg-series-3');
  });

  it('says none are on your names, and nothing about names to a reader with none', () => {
    render(<LiveWire items={items} book={{ mode: 'account', symbols: ['MSFT'] }} {...TODAY} />);
    expect(words(card())).toContain('None on your names');
    cleanup();
    render(<LiveWire items={items} {...TODAY} />);
    expect(words(card())).not.toContain('your names');
  });

  it('names the newest day when nothing is from today', () => {
    render(<LiveWire items={[news('old', { time: '2026-12-22T20:40:00Z' })]} {...TODAY} />);
    expect(words(card())).toContain('0The newest is from Wed 23 Dec');
    expect(within(card()).getByRole('img').querySelector('[data-part="None"]')).toBeTruthy();
  });

  it('on an empty page is nought over a hollow bar, and says which feeds are missing', () => {
    render(<LiveWire items={[]} connected={false} {...TODAY} />);
    expect(words(card())).toContain('0Signal changes appear after the next scan');
    expect(keys()).toEqual(['Signals0', 'News0', 'Events0']);
    expect(screen.getByText('Nothing on the wire yet.')).toBeTruthy();
    expect(screen.getByText('No news or calendar feed is connected here.')).toBeTruthy();
  });

  it('never counts a kind that could not be read as nought', () => {
    render(<LiveWire items={[signal('NVDA')]} unread={['news']} {...TODAY} />);
    expect(keys()).toEqual(['Signals1', 'Newsnot read', 'Events0']);
    cleanup();
    render(<LiveWire items={[news('old', { time: '2026-12-22T20:40:00Z' })]} unread={['signal']} {...TODAY} />);
    expect(words(card())).toContain('-The newest is from');
  });

  it('is left out where there is nothing to count: an empty Solo page, and a page that could not be read', () => {
    render(<LiveWire items={[]} solo {...TODAY} />);
    expect(screen.queryByRole('region', { name: 'New today' })).toBeNull();
    cleanup();
    render(<LiveWire items={[]} unread={['signal']} {...TODAY} />);
    expect(screen.queryByRole('region', { name: 'New today' })).toBeNull();
  });

  it('on the demo tour counts the examples and calls none of them new', () => {
    render(<LiveWire items={[news('s1', { sample: true }), signal('NVDA', { sample: true })]} {...TODAY} />);
    expect(words(screen.getByRole('region', { name: 'Examples on this page' }))).toContain('2');
    expect(screen.queryByText(/New today/)).toBeNull();
    expect(screen.getByText('Sample')).toBeTruthy();
  });
});

describe('a price on its row', () => {
  it('is the name\'s own, with its move in the colour of the move, and its source at the foot', () => {
    const { container } = render(<LiveWire items={[signal('NVDA'), dated('ADBE'), news('a', { ticker: 'RKLB' })]} prices={PRICES} {...TODAY} />);
    expect(words(screen.getByRole('button', { name: /^NVDA/ }))).toBe('NVDA US$182.40 +1.2% today Moved to Strong Signal 9:05am');
    expect(screen.getByText('+1.2% today').className).toContain('text-positive');
    expect(screen.getByText('-0.6% today').className).toContain('text-negative-soft');
    // A name the scan does not hold has no price, and no words in its place.
    expect(words(screen.getByRole('link', { name: /^RKLB/ }))).toBe('RKLB Headline a Example Newswire 7:40am');
    expect(words(container)).toContain('Scan 9:05am · Prices: Yahoo Finance · Headlines: Finnhub');
  });

  it('names no source for a price nobody can see', () => {
    const { container } = render(<LiveWire items={[news('a', { ticker: 'RKLB' })]} prices={PRICES} {...TODAY} />);
    expect(words(container)).not.toContain('Prices: Yahoo Finance');
  });

  it('is not made room for on an item about no one company', () => {
    render(<LiveWire items={[news('b')]} prices={PRICES} {...TODAY} />);
    expect(words(screen.getByRole('link', { name: /Headline b/ }))).toBe('Headline b Example Newswire 7:40am');
  });
});

describe('a change opened', () => {
  const daily = (ticker: string) => signal(ticker, { who: 'Nvidia · Semiconductors', read: read({ basis: 'daily', day: '2026-12-23' }) });
  /** A close a day to 24 Dec: 100 days, climbing a point every five. */
  const days: ScoreDay[] = Array.from({ length: 100 }, (_, at) => ({ day: new Date(Date.UTC(2026, 8, 16 + at)).toISOString().slice(0, 10), score: 68 + Math.floor(at / 5) }));
  const settle = (given: ScoreDay[] | null) => act(async () => answer(given));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;

  it('draws the score at each close and never past the close the change belongs to', async () => {
    render(<LiveWire items={[daily('LINEA')]} prices={{ LINEA: PRICES.NVDA! }} {...TODAY} />);
    expect(asked).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^LINEA/ }));
    expect(asked).toEqual([{ url: '/api/signals/history', body: '{"symbols":["LINEA"]}' }]);
    expect(dialog().querySelector('[data-score-reading]')).toBeTruthy();
    await settle(days);
    const chart = dialog().querySelector('[data-price-chart] svg')!;
    expect(chart.getAttribute('aria-label')).toBe('LINEA score at each close over a month, from 81 to 87');
    expect(words(dialog().querySelector('[data-score-source]'))).toBe('Scored from daily closes: Yahoo Finance, to Wed 23 Dec');
    expect(words(dialog())).toContain('Scoreout of 100');
    expect(words(dialog())).toContain('PriceUS$182.40+1.2% today');
    fireEvent.click(within(dialog()).getByText('3M'));
    expect(chart.getAttribute('aria-label')).toBe('LINEA score at each close over three months, from 69 to 87');
    expect(asked).toHaveLength(1);
  });

  it('says so when the scores could not be read, and asks again the next time', async () => {
    render(<LiveWire items={[daily('LINEB')]} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /^LINEB/ }));
    await settle(null);
    expect(words(dialog())).toContain('Data unavailable');
    expect(words(dialog())).toContain('88, up from 82');
    fireEvent.click(dialog().querySelector('button[aria-label="Back"]')!);
    fireEvent.click(screen.getByRole('button', { name: /^LINEB/ }));
    expect(asked).toHaveLength(2);
  });

  it('asks for no line for a scan\'s score, which has no close of its own to end on', () => {
    render(<LiveWire items={[signal('NVDA')]} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /^NVDA/ }));
    expect(words(dialog())).toContain('At the 9:05am scan, Thu 24 Dec');
    expect(asked).toEqual([]);
  });

  it('on a laptop opens beside the list, marks its row, and Back puts the cursor on it', () => {
    wide();
    const older = signal('OLDA', { who: 'Older name', time: '2026-12-22T22:05:00Z' });
    render(<LiveWire items={[news('a'), signal('AMD'), signal('NVDA'), dated('ADBE'), older]} {...TODAY} />);
    // Under "Show 1 more", so its place among the buttons counts that row too.
    expect(screen.getByRole('button', { name: 'Show 1 more' })).toBeTruthy();
    const row = () => screen.getByRole('button', { name: /^OLDA/ });
    fireEvent.click(row());
    const opened = screen.getByRole('region', { name: 'OLDA opened' });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opened);
    expect(within(opened).getByRole('heading', { name: 'OLDA' })).toBeTruthy();
    expect(row().closest('li')!.hasAttribute('data-picked')).toBe(true);
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('region', { name: 'OLDA opened' })).toBeNull();
    expect(document.activeElement).toBe(row());
  });
});
