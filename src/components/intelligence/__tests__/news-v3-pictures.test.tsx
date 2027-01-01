// @vitest-environment jsdom
/**
 * explore-intelligence-v3.html: every name talked about has its price over a bar for its stories, every story says how
 * its names moved, and an opened story leads with that count and lists each name with its last 30 days. The companies
 * and figures here are made up. 10 Dec 2026 is a Thursday.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/intelligence', useSearchParams: () => new URLSearchParams() }));

import { IntelligenceFeed } from '@/components/intelligence/IntelligenceFeed';
import { IntelligenceStory } from '@/components/intelligence/IntelligenceStory';
import { priceCredit } from '@/components/intelligence/price-credit';
import { mostMoved, moveCounts, namePrices, storyMoves, type StoryMoves } from '@/components/intelligence/story-moves';
import { demoDashboardData } from '@/lib/demo-data';
import type { IntelligenceItem } from '@/lib/intelligence';
import type { ScanLines } from '@/lib/watch-lines';
import type { SignalRow } from '@/types/scanner';

const NOW = new Date('2026-12-11T09:00:00Z');
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const row = (symbol: string, priceChange1d: number, extra: Partial<SignalRow> = {}): SignalRow => ({
  ...demoDashboardData.signals[0], symbol, close: 84.1, priceChange1d, priceDay: '2026-12-10', priceFinal: true, sample: false, lastUpdated: '2026-12-10T21:05:00Z', ...extra,
});
const ROWS = [row('NWRX', 1.84), row('KSLX', -0.42), row('BLDX', -3.1), row('FLTX', 0), row('QTMX', Number.NaN)];
const bySymbol = new Map(ROWS.map((signal) => [signal.symbol, signal]));
const moved = (tickers: string[]) => storyMoves(tickers, bySymbol, 'supabase', NOW);
const priced = (...symbols: string[]) => namePrices(ROWS, 'supabase', new Set(symbols));

const item = (over: Partial<IntelligenceItem>): IntelligenceItem => ({
  id: 'a', tickers: ['NWRX'], sourceType: 'news', sourceName: 'Example Newswire', sourceDomain: 'example.org', category: 'Earnings' as never,
  headline: 'Chip makers fall', summary: 'Chip makers fall', publishedAt: '2026-12-10T10:00:00Z', sentiment: 'neutral', relevance: 'high', hypeImpact: 'steady', ...over,
}) as IntelligenceItem;

/** Each part of a bar with its width, left to right. */
const parts = (root: Element) => [...root.querySelectorAll<HTMLElement>('[data-range-fill]')].map((fill) => `${fill.dataset.rangeFill} ${fill.style.width}`);

describe('how the names of a story moved', () => {
  it('counts each side, and a name with no move as not read, never as flat', () => {
    expect(moved(['NWRX', 'KSLX', 'BLDX', 'FLTX', 'QTMX', 'NOTX'])).toEqual({ up: 1, down: 2, flat: 1, unread: 2, day: 'on Thursday' });
    expect(moved(['QTMX', 'NOTX'])).toBeNull();
    expect(moved([])).toBeNull();
  });

  it('names the day only when every move is from it', () => {
    const open = ['OPNX', 'OPEN'].map((id) => row(id, 2, { priceFinal: false }));
    const byName = new Map(open.map((s) => [s.symbol, s]));
    expect(storyMoves(['OPNX', 'OPEN'], byName, 'supabase', new Date('2026-12-10T17:00:00Z'))?.day).toBe('today');
    expect(storyMoves(['OPNX', 'OPEN'], byName, 'supabase', NOW)?.day).toBe('on Thursday');
    const mixed = new Map([['NWRX', row('NWRX', 1)], ['OLDX', row('OLDX', 1, { priceDay: '2026-12-09' })]]);
    expect(storyMoves(['NWRX', 'OLDX'], mixed, 'supabase', NOW)?.day).toBe('last session');
  });

  it('leaves an example beside real rows out, and gives an all-example page its counts with no day', () => {
    const example = new Map([['SMPX', row('SMPX', 1.2, { sample: true })]]);
    expect(storyMoves(['SMPX'], example, 'supabase', NOW)).toBeNull();
    expect(storyMoves(['SMPX'], example, 'demo', NOW)).toEqual({ up: 1, down: 0, flat: 0, unread: 0, day: '' });
    expect(namePrices([...example.values()], 'supabase', new Set(['SMPX']))).toEqual({});
  });

  it('says where most of them are, out of the names that were read', () => {
    const counts = (up: number, down: number, flat = 0, unread = 0): StoryMoves => ({ up, down, flat, unread, day: 'today' });
    expect(mostMoved(counts(4, 11))).toBe('11 of 15 down');
    expect(mostMoved(counts(9, 6, 0, 3))).toBe('9 of 15 up');
    expect(mostMoved(counts(7, 7, 1))).toBe('7 up, 7 down');
    expect(mostMoved(counts(1, 0, 4))).toBe('4 of 5 flat');
    expect(moveCounts(counts(4, 11))).toEqual(['4 up today', '11 down']);
    expect(moveCounts(counts(0, 3, 1, 2))).toEqual(['3 down today', '1 flat', '2 not read']);
  });

  it('prints a price only for a name the page asks for and the scan holds', () => {
    expect(priced('NWRX', 'KSLX', 'NOTX')).toEqual({
      NWRX: { value: 'US$84.10', sub: '+1.8% Thu', tone: 'up' },
      KSLX: { value: 'US$84.10', sub: '-0.4% Thu', tone: 'down' },
    });
  });
});

describe('whose the prices are', () => {
  const credit = (...symbols: string[]) => priceCredit(ROWS, 'supabase', new Set(symbols), NOW);

  it('needs no day while every price says its own in its row', () => {
    expect(credit('NWRX', 'KSLX', 'NOTX')).toBe('Prices: Yahoo Finance');
  });

  it('names the close when a price stands beside a move that was not read', () => {
    expect(credit('NWRX', 'QTMX')).toBe("Prices: Yahoo Finance, Thursday's close");
    const undated = [row('NWRX', 1.84), row('OLDX', 1, { priceDay: null, lastUpdated: '' })];
    const byName = new Map(undated.map((s) => [s.symbol, s]));
    expect(storyMoves(['OLDX'], byName, 'supabase', NOW)).toBeNull();
    expect(storyMoves(['NWRX', 'OLDX'], byName, 'supabase', NOW)).toEqual({ up: 1, down: 0, flat: 0, unread: 1, day: 'on Thursday' });
    expect(namePrices(undated, 'supabase', new Set(['OLDX'])).OLDX).toMatchObject({ sub: 'Day not known', tone: 'flat' });
    expect(priceCredit(undated, 'supabase', new Set(['NWRX', 'OLDX']), NOW)).toBe('Prices: Yahoo Finance, the day was not read for every price');
  });

  it('credits nobody for a name with no price, or for an example', () => {
    expect(credit('NOTX')).toBeNull();
    expect(priceCredit(ROWS, 'demo', new Set(['NWRX']), NOW)).toBeNull();
    expect(priceCredit([row('SMPX', 1, { sample: true })], 'supabase', new Set(['SMPX']), NOW)).toBeNull();
  });

  it('is on the feed only while a price is', () => {
    const feed = [item({ tickers: ['KSLX', 'BLDX'] })];
    const props = { feed, zone: 'UTC', prices: priced('NWRX'), priceFrom: credit('NWRX'), hypeMap: { NWRX: { ticker: 'NWRX', recentCount: 4 } }, book: { mode: 'account' as const, symbols: ['KSLX'] } };
    const { container, rerender } = render(<IntelligenceFeed source="live" {...props} />);
    expect(container.textContent).toContain('News: Finnhub · Prices: Yahoo Finance · Most talked about counts news, not quality');
    fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
    expect(container.textContent).toContain('News: Finnhub · Most talked about counts news, not quality');
    rerender(<IntelligenceFeed source="sample" {...props} />);
    expect(container.textContent).not.toContain('Yahoo');
  });

  it('is on the feed for the move of a story about one name', () => {
    const { container } = render(<IntelligenceFeed source="live" zone="UTC" feed={[item({})]} hypeMap={{}} moves={{ a: moved(['NWRX']) }} prices={priced('NWRX')} priceFrom={credit('NWRX')} />);
    expect(container.textContent).toContain('News: Finnhub · Prices: Yahoo Finance · Most');
  });
});

describe('the feed', () => {
  it('gives each name talked about its price and a bar against the most talked about', () => {
    const hypeMap = { NWRX: { ticker: 'NWRX', recentCount: 40 }, KSLX: { ticker: 'KSLX', recentCount: 10 }, NOTX: { ticker: 'NOTX', recentCount: 5 } };
    render(<IntelligenceFeed source="live" zone="UTC" feed={[item({})]} hypeMap={hypeMap} names={{ NWRX: 'Northwind Robotics' }} prices={priced('NWRX', 'KSLX', 'NOTX')} />);
    const card = screen.getByRole('region', { name: 'Most talked about' });
    expect(parts(card)).toEqual(['row 100%', 'row 25%', 'row 12.5%']);
    const [first, second, third] = within(card).getAllByRole('listitem');
    expect(within(first!).getByText('Northwind Robotics')).toBeTruthy();
    expect(within(first!).getByText('US$84.10')).toBeTruthy();
    expect(within(first!).getByText('+1.8% Thu').className).toContain('text-positive');
    expect(within(second!).getByText('-0.4% Thu').className).toContain('text-negative');
    // Not in the scan: its stories still count, and it has no price rather than a made-up one.
    expect(within(third!).getByText('5 stories in 7 days')).toBeTruthy();
    expect(third!.textContent).not.toContain('$');
  });

  it('shows how a story\'s names moved as a bar and in words, all one tap', () => {
    const tickers = ['NWRX', 'KSLX', 'BLDX', 'QTMX'];
    render(<IntelligenceFeed source="live" zone="UTC" feed={[item({ tickers })]} hypeMap={{}} moves={{ a: moved(tickers) }} />);
    const link = screen.getByRole('link', { name: /Chip makers fall/ });
    expect(link.getAttribute('href')).toBe('/intelligence/a');
    // One in four rose, two fell, and the place of the one not read is left empty.
    expect(parts(link)).toEqual(['Up 25%', 'Down 50%']);
    expect(link.textContent).toMatch(/Example Newswire · 4 names\s*1 up on Thursday\s*2 down\s*1 not read/);
  });

  it('gives a story about one name that name\'s own move, and no bar', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={[item({})]} hypeMap={{}} moves={{ a: moved(['NWRX']) }} prices={priced('NWRX')} />);
    const link = screen.getByRole('link', { name: /Chip makers fall/ });
    expect(within(link).getByText('NWRX +1.8% Thu')).toBeTruthy();
    expect(parts(link)).toEqual([]);
  });

  it('a story with no move read keeps its row, with no bar and no count', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={[item({ tickers: ['QTMX', 'NOTX'] })]} hypeMap={{}} moves={{ a: null }} />);
    const link = screen.getByRole('link', { name: /Chip makers fall/ });
    expect(link.textContent?.trim()).toMatch(/2 names$/);
    expect(parts(link)).toEqual([]);
  });
});

describe('an opened story', () => {
  const tickers = ['NWRX', 'KSLX', 'BLDX', 'FLTX', 'QTMX'];
  const open = (over: Partial<Parameters<typeof IntelligenceStory>[0]> = {}) =>
    render(<IntelligenceStory item={item({ tickers })} source="live" names={{}} zone="UTC" moves={moved(tickers)} prices={priced(...tickers)} {...over} />);

  it('leads with where most of its names are, over a bar with its counts', () => {
    open();
    const card = screen.getByRole('region', { name: 'The story' });
    expect(within(card).getByText('Names in this story, on Thursday')).toBeTruthy();
    expect(within(card).getByText('2 of 4 down')).toBeTruthy();
    expect(within(card).getByText('Move not read for 1 more')).toBeTruthy();
    expect(parts(card)).toEqual(['Up 20%', 'Down 40%', 'Flat 20%']);
    expect(card.textContent).toMatch(/Up 1\s*Down 2\s*Flat 1/);
    expect(card.textContent).not.toContain('Tagged to');
  });

  it('says whose the prices are on its last line, and nothing when it has none', () => {
    const { container, unmount } = open({ priceFrom: 'Prices: Yahoo Finance', updatedAt: '2026-12-10T01:00:00Z' });
    expect(container.textContent).toContain('Feed updated Thu 10 Dec, 1am · No link stored for this story · Prices: Yahoo Finance · Research');
    unmount();
    open({ prices: {}, priceFrom: null });
    expect(document.body.textContent).not.toContain('Yahoo');
  });

  it('says how many names it is about when no move was read, and draws nothing', () => {
    open({ moves: null, prices: {} });
    expect(screen.getByText('Tagged to 5 names Lyra scans.')).toBeTruthy();
    expect(document.querySelector('[data-range-bar]')).toBeNull();
  });

  it('a story about one name leaves the figure to that name\'s row', () => {
    open({ item: item({}), moves: moved(['NWRX']) });
    expect(within(screen.getByRole('region', { name: 'The story' })).queryByText(/of 1|Names in this story/)).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Names in this story' })).getByText('+1.8% Thu')).toBeTruthy();
  });

  it('draws each name\'s last 30 days once they are read, on one scale, and keeps Show all in the card', async () => {
    let arrive: (lines: ScanLines) => void = () => undefined;
    const lines = new Promise<ScanLines>((resolve) => { arrive = resolve; });
    open({ lines });
    const card = screen.getByRole('region', { name: 'Names in this story' });
    expect(card.querySelectorAll('[data-line-room] svg')).toHaveLength(0);
    await act(async () => { arrive({ NWRX: { closes: [100, 110, 120], to: '2026-12-10' }, KSLX: { closes: [100, 95, 90], to: '2026-12-10' } }); await lines; });
    expect(card.querySelectorAll('[data-line-room] svg')).toHaveLength(2);
    expect(card.querySelector('[data-lines-span]')?.textContent).toMatch(/lines show 30 days, -10% to \+20%/);
    expect(within(card).getByRole('link', { name: 'Show all 5' }).getAttribute('href')).toBe('/intelligence/a?names=all');
  });

  it('stands without the lines when they cannot be read', async () => {
    const lines = Promise.reject(new Error('no closes'));
    await act(async () => { open({ lines }); await lines.catch(() => undefined); });
    expect(within(screen.getByRole('region', { name: 'Names in this story' })).getAllByText('US$84.10')).toHaveLength(4);
  });
});
