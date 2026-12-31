// @vitest-environment jsdom
/**
 * /wire as explore-wire-v3.html draws it: a switch of four, Everything or My names, a card for each day, one tap a row
 * with what happened under its company, one source line; and a signal change opened with its before and after.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import { buildLiveWire, type FeedItem } from '@/lib/feed';
import type { CalendarEvent } from '@/lib/calendar';
import type { SignalChangeRead } from '@/types/scanner';

// The opened score line is its own test (wire-v3-pictures): here its read is never answered.
beforeEach(() => void vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const read = (over: Partial<SignalChangeRead> = {}): SignalChangeRead => ({ score: 88, was: 72, basis: 'scan', status: 'strong_setup', wasStatus: 'watchlist_setup', momentum: 'Improving but has not confirmed', ...over });
const change = (ticker: string, over: Partial<SignalChangeRead> = {}): FeedItem => ({
  id: `sig-${ticker}`, kind: 'signal', tone: 'pos', ticker, text: 'the engine\'s own sentence', time: '2026-12-12T22:05:00Z', source: 'Signal engine', who: 'Nvidia · Semiconductors', company: 'Nvidia', read: read(over),
});
const news: FeedItem = { id: 'n1', kind: 'news', tone: 'pos', ticker: 'RKLB', who: 'Rocket Lab', company: 'Rocket Lab', text: 'Rocket Lab wins NASA launch award', time: '2026-12-12T20:40:00Z', source: 'Reuters', url: 'https://example.com/a' };
const event = (ticker: string, date: string, title = `${ticker} Earnings`): CalendarEvent => ({ id: `e-${ticker}`, date, type: 'earnings', ticker, title, importance: 'medium' });
const TODAY = { zone: 'Australia/Sydney', todayIso: '2026-12-13' };
const words = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim();
/** By its place on the page: jsdom cannot work out roles while the view is open. */
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;

describe('a row on the wire', () => {
  it('says whose it is, then what happened, then where it came from and when', () => {
    render(<LiveWire items={[change('NVDA'), news]} {...TODAY} />);
    const day = screen.getByRole('region', { name: 'Today' });
    expect(words(within(day).getByRole('button'))).toBe('NVDA Nvidia Moved to Strong Signal 9:05am');
    expect(words(within(day).getByRole('link'))).toBe('RKLB Rocket Lab Rocket Lab wins NASA launch award Reuters 7:40am');
  });

  it.each([
    ['a fall into another status', { score: 64, was: 80, status: 'watchlist_setup', wasStatus: 'strong_setup' }, 'Eased to Forming'],
    ['a fall out of every status', { score: 40, was: 62, status: 'no_signal', wasStatus: 'watchlist_setup' }, 'Eased to no setup'],
    ['the same status', { score: 100, was: 80, wasStatus: 'strong_setup' }, 'Score rose, still Strong'],
    ['a status before that was not kept', { score: 100, was: 73, wasStatus: null }, 'Score rose, now Strong'],
  ] as const)('claims a move only when the status before is known and different: %s', (_what, over, sentence) => {
    render(<LiveWire items={[change('NVDA', over)]} {...TODAY} />);
    expect(screen.getByText(sentence)).toBeTruthy();
  });

  it('ends on one source line naming the scan and the read of the headlines', () => {
    const { container } = render(<LiveWire items={[change('NVDA'), news]} newsReadAt="2026-12-12T06:34:00Z" {...TODAY} />);
    expect(words(container)).toMatch(/Scan 9:05am · Headlines: Finnhub, read 5:34pm, 12 Dec · Research, not advice · How it works$/);
  });
});

describe('a daily score', () => {
  // Scored on Friday 11 Dec's close; Lyra last read prices at 1:41pm on Sunday.
  const daily = (ticker: string, day: string | null): FeedItem => ({ ...change(ticker, { basis: 'daily', day }), time: '2026-12-13T02:41:00Z' });
  const headline = (id: string, time: string): FeedItem => ({ ...news, id, ticker: 'NVDA', text: `Headline ${id}`, url: `https://example.com/${id}`, time });

  it('stands under the day it closed, and says so, never the time prices were last read', () => {
    const { container } = render(<LiveWire items={[daily('NVDA', '2026-12-11'), news]} {...TODAY} />);
    expect(words(within(screen.getByRole('region', { name: 'Fri 11 Dec' })).getByRole('button'))).toBe('NVDA Nvidia Moved to Strong Signal At the close');
    expect(within(screen.getByRole('region', { name: 'Today' })).queryByText(/NVDA/)).toBeNull();
    expect(words(container)).toMatch(/Scores at the Fri 11 Dec close, Yahoo Finance prices read 1:41pm · Headlines: Finnhub · Research, not advice · How it works$/);
    expect(words(container)).not.toContain('Scan ');
  });

  it('names each close when exchanges closed on different days', () => {
    const { container } = render(<LiveWire items={[daily('NVDA', '2026-12-10'), daily('BHP.AX', '2026-12-11')]} {...TODAY} />);
    expect(words(container)).toContain('Scores at the Thu 10 Dec and Fri 11 Dec closes, Yahoo Finance prices read 1:41pm');
  });

  it('gives no time at all when the read does not know its day', () => {
    render(<LiveWire items={[daily('NVDA', null)]} {...TODAY} />);
    expect(words(screen.getByRole('button', { name: /^NVDA/ }))).toMatch(/Signal$/);
  });

  it('opens with its close, when prices were read, and the headlines of that day on its exchange', () => {
    // 9am Saturday in Sydney is still Friday in New York; 9am Friday in Sydney is Thursday there.
    const items = [daily('NVDA', '2026-12-11'), headline('after', '2026-12-11T22:00:00Z'), headline('before', '2026-12-10T22:00:00Z')];
    render(<LiveWire items={items} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /^NVDA/ }));
    const text = words(dialog());
    expect(text).toContain('At the Fri 11 Dec close');
    expect(text).toContain('Compared with the trading day before.');
    expect(text).toContain('Headline after');
    expect(text).not.toContain('Headline before');
    expect(text).toContain('Prices read');
  });
});

describe('a signal change opened', () => {
  const open = (over: Partial<SignalChangeRead> = {}) => {
    render(<LiveWire items={[change('NVDA', over)]} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /^NVDA/ }));
    return dialog();
  };

  it('gives the score and status before and after, and one gradient Open', () => {
    const view = open();
    expect(view.querySelector('h2')!.textContent).toBe('NVDA');
    const text = words(view);
    expect(text).toContain('Nvidia · Semiconductors');
    expect(text).toContain('At the 9:05am scan, Sun 13 Dec');
    expect(text).toContain('StrongWas Forming · score 88, up from 72');
    expect(text).toContain('What movedImproving but has not confirmed');
    expect(text).toContain('Compared with the scan before.');
    expect([...view.querySelectorAll('[class*="lyra-brand-gradient"]')].map((link) => link.textContent)).toEqual(['Open NVDA']);
  });

  it('says nothing about a status before that was not kept', () => {
    const text = words(open({ wasStatus: null, momentum: undefined }));
    expect(text).toContain('StrongScore 88, up from 72');
    expect(text).not.toMatch(/Was |before too|What moved/);
  });
});

describe('dates on the wire', () => {
  const dated = (events: CalendarEvent[]) => buildLiveWire([], [], events, false, false, false, false, TODAY.todayIso);

  it('leaves tomorrow to the calendar, and keeps today and yesterday on their own days', () => {
    render(<LiveWire items={dated([event('AAA', '2026-12-12'), event('BBB', '2026-12-13'), event('CCC', '2026-12-14')])} {...TODAY} />);
    expect(within(screen.getByRole('region', { name: 'Today' })).getByText('BBB')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Yesterday, Sat 12 Dec' })).getByText('AAA')).toBeTruthy();
    expect(screen.queryByText('CCC')).toBeNull();
  });

  it('puts a date with no time after what happened at a time', () => {
    const { container } = render(<LiveWire items={[...dated([event('BBB', '2026-12-13')]), news]} {...TODAY} />);
    expect(words(container).indexOf('Rocket Lab wins')).toBeLessThan(words(container).indexOf('BBB'));
  });

  it('leaves out a company Lyra cannot name, unless the reader holds or watches it', () => {
    const items = [...dated([event('AIMUF', '2026-12-13'), event('OWNF', '2026-12-13')]), news];
    render(<LiveWire items={items} unlisted={['AIMUF', 'OWNF']} book={{ mode: 'account', symbols: ['OWNF'] }} {...TODAY} />);
    expect(screen.queryByText('AIMUF')).toBeNull();
    expect(screen.getByText('OWNF')).toBeTruthy();
  });

  it('opens its calendar entry, not the page of the feed it came from', () => {
    render(<LiveWire items={dated([event('BBB', '2026-12-13')])} {...TODAY} />);
    expect(screen.queryByRole('link', { name: /BBB/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /BBB Earnings/ }));
    // By its words: jsdom cannot work out roles inside the open drawer.
    expect(screen.getByText(/^Open BBB/).closest('a')?.getAttribute('href')).toBe('/tickers/BBB');
  });
});

describe('an event opened from the wire', () => {
  it('says it is still today on its own market, as /calendar does', () => {
    // Sunday in Sydney, still Saturday in New York.
    const items = buildLiveWire([], [], [event('AAA', '2026-12-12')], false, false, false, false, TODAY.todayIso);
    render(<LiveWire items={items} marketToday={{ us: '2026-12-12', au: '2026-12-13' }} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: /AAA Earnings/ }));
    expect(screen.getByText(/Today in New York/)).toBeTruthy();
    expect(screen.queryByText(/1d ago/)).toBeNull();
  });

  // AAA reported on the Saturday; the reader opens it on the Sunday.
  const openedEvent = (props: Partial<Parameters<typeof LiveWire>[0]>) => {
    const items = buildLiveWire([], [], [event('AAA', '2026-12-12')], false, false, false, false, TODAY.todayIso);
    render(<LiveWire items={items} {...TODAY} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /AAA Earnings/ }));
    return words(document.querySelector('[role="dialog"]')!);
  };
  afterEach(() => window.localStorage.clear());

  const inAccount: Array<[string, string[], string[], RegExp]> = [
    ['held and watched', ['AAA'], ['aaa'], /In your bookHeld, on your watchlist/],
    ['held', ['AAA'], [], /In your bookHeld(?!,)/],
    ['watched', [], ['AAA'], /In your bookOn your watchlist/],
  ];
  it.each(inAccount)('says where the name sits in an account\'s book, as /calendar does: %s', (_what, held, watched, said) => {
    expect(openedEvent({ book: { mode: 'account', symbols: ['AAA'] }, held, watched })).toMatch(said);
  });

  it('reads the two lists of a book kept on this device', () => {
    window.localStorage.setItem('lyra.portfolio.holdings', JSON.stringify([{ symbol: 'AAA', quantity: 1, averageBuyPrice: 10 }]));
    window.localStorage.setItem('lyra.watchlist.items', JSON.stringify([{ symbol: 'ZZZ' }]));
    expect(openedEvent({ book: { mode: 'device' } })).toMatch(/In your bookHeld(?!,)/);
  });

  it('says nothing about a book for a name that is not in it, or for a reader with no book of their own', () => {
    expect(openedEvent({ book: { mode: 'account', symbols: ['ZZZ'] }, held: ['ZZZ'], watched: [] })).not.toContain('In your book');
    cleanup();
    // A sample book is nobody's: without a book that is the reader's own, the lists are not read.
    expect(openedEvent({ held: ['AAA'], watched: ['AAA'] })).not.toContain('In your book');
  });

  it('carries the company and its group under the title, as /calendar does', () => {
    expect(openedEvent({ companies: { AAA: { company: 'Alpha Corp', group: 'Software' } } })).toContain('AAA · Alpha Corp · Software');
  });
});

describe('My names', () => {
  const items = [change('NVDA'), news];

  it('is there for every reader, and keeps only the names in the book', () => {
    render(<LiveWire items={items} book={{ mode: 'account', symbols: ['RKLB'] }} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'My names' }));
    expect(screen.queryByRole('button', { name: /^NVDA/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Rocket Lab wins/ })).toBeTruthy();
  });

  it('tells a reader with no names what would be here, with the way back', () => {
    render(<LiveWire items={items} {...TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'My names' }));
    expect(screen.getByText('You have no names here yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
    expect(screen.getByRole('button', { name: /^NVDA/ })).toBeTruthy();
  });
});
