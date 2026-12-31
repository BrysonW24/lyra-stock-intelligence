// @vitest-environment jsdom
/** A watched name with no new price, as drawn in mockups/partial-on-pages-v3.html, 5: the row, the line under the list and the counts. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WatchlistCounts } from '@/components/watchlist/WatchlistCounts';
import { watchlistSource } from '@/components/watchlist/WatchlistIntro';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { noNewPriceWords, withLateRows } from '@/components/watchlist/late-rows';
import type { WatchlistRow } from '@/types/scanner';

vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

const row = (symbol: string, day: string, more: Partial<WatchlistRow> = {}) => ({
  symbol, companyName: symbol, category: 'Chips', currentPrice: 102, targetBuyZone: 100, targetSignalScore: 60, distanceToTarget: 2,
  signalScore: 81, scoreDelta: 4, signalStatus: 'strong_setup', triggerState: 'triggered', scanned: true, dayChangePct: 1.2,
  priceAsOf: `${day}T21:00:00Z`, priceBarDay: day, priceFinal: true, rsi: 44, macdHistogram: 0.3, volumeRatio: 1.4, alertStatus: 'Dormant', notes: 'My note',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: ['Old reason'], riskNotes: [] }, ...more,
}) as unknown as WatchlistRow;
const late = [{ symbol: 'WOLF', companyName: 'Wolfspeed', priceDay: '2026-12-24' }];
const rows = [row('WOLF', '2026-12-24', { distanceToTarget: 1 }), row('NVDA', '2026-12-30'), row('AMD', '2026-12-30'), row('TXN', '2026-12-30')];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T06:00:00Z') });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const list = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-watch-list]')!;

it('says the day of its last price where the move was, and draws nothing from the old price', () => {
  const { container } = render(<WatchTriggers rows={rows} signals={[]} late={late} soloMode={false} simple />);
  const items = [...list(container).children] as HTMLElement[];
  // The nearest level is WOLF's by the old price, and an old price puts no name first.
  expect(items.map((item) => /NVDA|AMD|TXN|WOLF/.exec(item.textContent ?? '')?.[0])).toEqual(['NVDA', 'AMD', 'TXN', 'WOLF']);
  const wolf = items[3]!;
  expect(within(wolf).getByText('Price from 24 Dec')).toBeTruthy();
  expect(wolf.querySelector('[data-level-gap]')).toBeNull();
  expect(wolf.textContent).not.toMatch(/\+1\.2%|Near your level|Price unavailable/);
  expect(items[0]!.textContent).toContain('+1.2%');
});

it('says how many moved, to which day, and who did not', () => {
  const { container } = render(<WatchTriggers rows={rows} signals={[]} late={late} soloMode={false} simple />);
  const words = container.querySelector('[data-watchlist-source]')!.textContent!;
  expect(words).toContain('3 of your 4 moved to Wed 30 Dec.');
  expect(words).toContain('WOLF has no new price.');
  expect(words).not.toContain('Prices at the last close');
});

it('keeps the last price with its own day in the opened row, with no score, reading or gap from it', () => {
  const { container } = render(<WatchTriggers rows={rows} signals={[]} late={late} soloMode={false} simple />);
  const wolf = list(container).children[3] as HTMLElement;
  fireEvent.click(within(wolf).getAllByRole('button')[0]!);
  const last = wolf.querySelector('[data-no-score-for-now]')!;
  expect(last.textContent).toMatch(/Last price .*102\.00.*24 Dec/);
  expect(last.textContent).toContain('No score for now.');
  expect(wolf.textContent).toContain('My note');
  expect(wolf.querySelector('[data-watch-chart]')).toBeNull();
  expect(wolf.textContent).not.toMatch(/RSI|Score change|Level gap|Old reason|Alert rule met|81/);
});

it('keeps a price asked for on its own that is newer than the last scan, with its move and gap, and leaves out only the score', () => {
  // No scan for over five days, so no row in the scan: the price is a quote, dated by its own session.
  const quoted = row('WOLF', '2026-12-30', { currentPrice: 110, distanceToTarget: 10, dayChangePct: 3.4, scanned: false, signalScore: 81, priceBarDay: undefined, priceSessionDate: '2026-12-30', rsi: Number.NaN } as Partial<WatchlistRow>);
  const { container } = render(<WatchTriggers rows={[quoted, ...rows.slice(1)]} signals={[]} late={late} soloMode={false} simple />);
  const wolf = [...list(container).children].find((item) => item.textContent?.includes('WOLF')) as HTMLElement;
  expect(wolf.textContent).toMatch(/110\.00/);
  expect(wolf.textContent).toContain('+3.4%');
  expect(wolf.querySelector('[data-level-gap]')).toBeTruthy();
  expect(wolf.textContent).not.toContain('Price from');
  fireEvent.click(within(wolf).getAllByRole('button')[0]!);
  expect(wolf.querySelector('[data-no-score-for-now]')?.textContent).toBe('No score for now.The last one used old prices.');
  expect(wolf.textContent).not.toMatch(/81|RSI|24 Dec/);
  // Every price is from one close, so the line under the list says that and nobody is left behind.
  const words = container.querySelector('[data-watchlist-source]')!.textContent;
  expect(words).toContain('Prices at the last close, Wed 30 Dec');
  expect(words).not.toContain('no new price');
});

it('goes by the day of the price, whichever way it is dated', () => {
  const quote = (more: Partial<WatchlistRow>) => withLateRows([row('WOLF', '2026-12-24', { priceBarDay: undefined, ...more } as Partial<WatchlistRow>)], late)[0]!;
  expect(quote({ priceAsOf: '2026-12-30T20:00:00Z' }).behind).toBeUndefined();
  expect(quote({ priceAsOf: '2026-12-30T20:00:00Z' }).signalScore).toBeNull();
  expect(quote({ priceAsOf: '2026-12-24T18:00:00Z' }).behind?.day).toBe('2026-12-24');
  expect(quote({ priceAsOf: null }).behind?.price).toBe(102);
  // A rule on the score alone was met by the old score; one on a price level is measured again.
  expect(quote({ priceAsOf: '2026-12-30T20:00:00Z', targetBuyZone: null }).triggerState).toBe('not_ready');
});

it('says the same in the wide table', () => {
  const { container } = render(<WatchTriggers rows={rows} signals={[]} late={late} soloMode={false} />);
  const wolf = [...container.querySelectorAll('[data-watch-table] tbody tr')].find((line) => line.textContent?.includes('WOLF'))!;
  expect(wolf.textContent).toContain('Price from 24 Dec');
  expect(wolf.textContent).toContain('No score for now');
  expect(wolf.querySelector('[data-level-gap]')?.textContent).toBe('-');
  expect(wolf.textContent).not.toMatch(/81|\+1\.2%|102\.00|triggered/);
});

it('changes nothing when no watched name is late', () => {
  // React numbers its ids afresh for each drawing.
  const html = (container: HTMLElement) => container.innerHTML.replace(/_r_\w+_/g, 'id');
  const plain = html(render(<WatchTriggers rows={rows.slice(1)} signals={[]} soloMode={false} />).container);
  cleanup();
  expect(html(render(<WatchTriggers rows={rows.slice(1)} signals={[]} late={late} soloMode={false} />).container)).toBe(plain);
  expect(plain).toContain('Prices at the last close, Wed 30 Dec');
});

it('counts a late name as watched, and not as near, strong or triggered', () => {
  render(<WatchlistCounts rows={withLateRows(rows, late)} />);
  expect(screen.getByText('4 names \u00b7 3 near your level \u00b7 3 strong')).toBeTruthy();
});

it('names two, counts more, and keeps the source and the score bands', () => {
  expect(noNewPriceWords(['WOLF', 'CREE'])).toBe('WOLF and CREE have no new price.');
  expect(noNewPriceWords(['A', 'B', 'C'])).toBe('3 names have no new price.');
  const behind = { moved: 0, of: 1, names: ['WOLF'] };
  expect(watchlistSource({ closeDay: null, formMore: false, soloMode: false, behind }).lines[0]).toBe('WOLF has no new price.');
  expect(watchlistSource({ closeDay: 'Wed 30 Dec', from: 'Yahoo Finance', formMore: true, soloMode: false, behind: { moved: 3, of: 4, names: ['WOLF'] } }).lines.slice(0, 3))
    .toEqual(['3 of your 4 moved to Wed 30 Dec.', 'WOLF has no new price.', 'Prices from Yahoo Finance.']);
  // Every name in the count is told: a departed or unread one has no price at all.
  expect(watchlistSource({ closeDay: 'Wed 30 Dec', from: 'Yahoo Finance', formMore: false, soloMode: false, behind: { moved: 2, of: 4, names: ['WOLF'] } }).lines)
    .toEqual(['2 of your 4 moved to Wed 30 Dec.', 'WOLF has no new price.', '1 other has no price.', 'Prices from Yahoo Finance.']);
});
