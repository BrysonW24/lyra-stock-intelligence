/**
 * What the server reads for /story's pictures: whose names are priced, which session the pulse and bars
 * are from, and the yield with its recorded closes. Each part fails on its own and is then left out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketContextSnapshot } from '@/lib/market-context';
import { readStoryPictures, storySession, storyYield, YIELD_SYMBOL } from '@/lib/market-story/server-pictures';
import type { DashboardData } from '@/types/scanner';

const mocks = vi.hoisted(() => ({
  available: vi.fn(),
  latest: vi.fn(),
  solo: vi.fn(),
  lines: vi.fn(),
  closes: vi.fn(),
  quotes: vi.fn(),
}));

vi.mock('@/lib/updates/store', () => ({ updatesAvailable: () => mocks.available() }));
vi.mock('@/lib/updates/last-read', () => ({ latestReadForPage: () => mocks.latest() }));
// The saved copy's figures are another file's work: here the read comes back as it was found.
vi.mock('@/lib/updates/saved-facts', () => ({ withSavedFigures: async (found: unknown) => found }));
vi.mock('@/lib/updates/solo-read', () => ({ loadSoloRead: () => mocks.solo() }));
vi.mock('@/lib/updates/name-lines', () => ({ readNameLines: (symbols: readonly string[]) => mocks.lines(symbols) }));
vi.mock('@/lib/world/stored', () => ({ readRecordedCloses: (...asked: unknown[]) => mocks.closes(...asked) }));
vi.mock('@/lib/updates/your-names', () => ({ quotesFor: (data: unknown, only?: readonly string[]) => mocks.quotes(data, only) }));

const NOW = new Date('2026-12-23T22:30:00Z');
const view = { names: 40, up: 12, down: 25, flat: 3, middle: -0.6, strong: [], left: [], rises: [], falls: [], groups: [{ name: 'Banks', mean: 0.3 }, { name: 'Semiconductors', mean: -2.1 }] };
const published = { read: { session: '2026-12-23' }, figures: { view, computedAt: '2026-12-23T21:40:00Z' } };
const live = { source: 'live', capturedAt: '2026-12-23T22:05:00Z', yield10y: 4.31, yield10yChangePct: 0.8, days: { yield_10y: '2026-12-23' } } as unknown as MarketContextSnapshot;
/** Recorded bars at 4pm in New York on each day. */
const bars = (days: string[], closes: number[]) => ({ closes, times: days.map((day) => Date.parse(`${day}T21:00:00Z`) / 1000), timezone: 'America/New_York', period: null });
const recorded = (days: string[], closes: number[]) => ({ status: 'ok', series: new Map([[YIELD_SYMBOL, { bars: bars(days, closes), latest: days[days.length - 1] }]]) });

const scanned = ['TXN', 'NVDA', 'AMD', 'MSFT', 'AAPL', 'ZZZ'];
const data = (over: Partial<Record<keyof DashboardData, unknown>>) => ({ mode: 'supabase', signals: scanned.map((symbol) => ({ symbol })), portfolio: [], watchlist: [], ...over }) as unknown as DashboardData;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.available.mockReturnValue(true);
  mocks.latest.mockResolvedValue(published);
  mocks.solo.mockResolvedValue(null);
  mocks.lines.mockImplementation(async (symbols: readonly string[]) => Object.fromEntries(symbols.map((symbol) => [symbol, [{ day: '2026-12-22', close: 1 }, { day: '2026-12-23', close: 2 }]])));
  mocks.closes.mockResolvedValue(recorded(['2026-11-10', '2026-11-24', '2026-12-22', '2026-12-23'], [4, 4.2, 4.3, 4.31]));
  // A quote for each scanned name asked for: every scanned name when none is named.
  mocks.quotes.mockImplementation((_data: unknown, only?: readonly string[]) => Object.fromEntries((only ?? scanned).filter((symbol) => scanned.includes(symbol)).map((symbol) => [symbol, { company: '', price: 'US$1.00', move: 1, moveText: '+1.0% today' }])));
});

describe('whose names are priced', () => {
  it("prices an account's own names, and reads 30 days of closes for the first four", async () => {
    const pictures = await readStoryPictures(data({ portfolio: [{ symbol: 'txn' }, { symbol: 'NVDA' }], watchlist: [{ symbol: 'AMD' }, { symbol: 'QQQ' }, { symbol: 'MSFT' }, { symbol: 'AAPL' }] }), live, NOW);
    expect(mocks.quotes.mock.calls[0]?.[1]).toEqual(['TXN', 'NVDA', 'AMD', 'QQQ', 'MSFT', 'AAPL']);
    // QQQ is not scanned, so it has no price and no line is read for it.
    expect(Object.keys(pictures.quotes)).toEqual(['TXN', 'NVDA', 'AMD', 'MSFT', 'AAPL']);
    expect(mocks.lines).toHaveBeenCalledWith(['TXN', 'NVDA', 'AMD', 'MSFT']);
    expect(Object.keys(pictures.lines)).toEqual(['TXN', 'NVDA', 'AMD', 'MSFT']);
  });

  it('sends Solo every scanned price and reads no closes: its names never leave the device', async () => {
    const pictures = await readStoryPictures(data({ mode: 'solo' }), live, NOW);
    expect(mocks.quotes.mock.calls[0]?.[1]).toBeUndefined();
    expect(Object.keys(pictures.quotes)).toEqual(scanned);
    expect(mocks.lines).toHaveBeenCalledWith([]);
  });

  it('prices nothing for a sample book, or for an account whose data could not be read', async () => {
    expect((await readStoryPictures(data({ mode: 'demo', portfolio: [{ symbol: 'TXN' }] }), live, NOW)).quotes).toEqual({});
    expect((await readStoryPictures(data({ unavailable: true, portfolio: [{ symbol: 'TXN' }] }), live, NOW)).quotes).toEqual({});
    expect(mocks.quotes).not.toHaveBeenCalled();
  });
});

describe('the session behind the pulse and the bars', () => {
  it('is the published read with its own figures', async () => {
    expect(await storySession('supabase')).toEqual({ day: '2026-12-23', up: 12, down: 25, flat: 3, groups: view.groups, readAt: '2026-12-23T21:40:00Z' });
  });

  it('is left out when none is published, the figures are not that read\'s, or the store is not set up', async () => {
    mocks.latest.mockResolvedValueOnce({ read: null, figures: null });
    expect(await storySession('supabase')).toBeNull();
    mocks.latest.mockResolvedValueOnce({ read: { session: '2026-12-23' }, figures: null });
    expect(await storySession('supabase')).toBeNull();
    mocks.available.mockReturnValue(false);
    expect(await storySession('supabase')).toBeNull();
  });

  it('is left out when the read fails or is slower than the story waits', async () => {
    mocks.latest.mockRejectedValueOnce(new Error('store down'));
    expect(await storySession('supabase')).toBeNull();
    mocks.latest.mockReturnValueOnce(new Promise(() => {}));
    expect(await storySession('supabase', 5)).toBeNull();
  });

  it("is Solo's own read in Solo, never the published one", async () => {
    mocks.solo.mockResolvedValue({ session: '2026-12-23', publishedAt: '2026-12-23T21:45:00Z', view });
    expect(await storySession('solo')).toMatchObject({ day: '2026-12-23', up: 12, readAt: '2026-12-23T21:45:00Z' });
    expect(mocks.latest).not.toHaveBeenCalled();
  });
});

describe('the 10-year yield', () => {
  it('is the snapshot figure with the recorded closes of its last 30 days', async () => {
    expect(await storyYield(live, NOW.getTime())).toEqual({ level: 4.31, changePct: 0.8, day: '2026-12-23', readAt: '2026-12-23T22:05:00Z', closes: [4.2, 4.3, 4.31], from: '2026-11-24', to: '2026-12-23' });
    expect(mocks.closes.mock.calls[0]?.[0]).toEqual([YIELD_SYMBOL]);
  });

  it('keeps the figure and draws no line when the closes could not be read', async () => {
    mocks.closes.mockResolvedValueOnce({ status: 'failed' });
    expect(await storyYield(live, NOW.getTime())).toMatchObject({ level: 4.31, closes: [], from: null, to: null });
    mocks.closes.mockRejectedValueOnce(new Error('no answer'));
    expect(await storyYield(live, NOW.getTime())).toMatchObject({ level: 4.31, closes: [] });
  });

  it('is left out for a sample snapshot, or one with no yield', async () => {
    expect(await storyYield({ ...live, source: 'sample' } as MarketContextSnapshot, NOW.getTime())).toBeNull();
    expect(await storyYield({ ...live, yield10y: null } as MarketContextSnapshot, NOW.getTime())).toBeNull();
    expect(await storyYield(null, NOW.getTime())).toBeNull();
    expect(mocks.closes).not.toHaveBeenCalled();
  });
});

it('still gives the other parts when one could not be read', async () => {
  mocks.latest.mockRejectedValue(new Error('store down'));
  mocks.lines.mockRejectedValue(new Error('no prices'));
  const pictures = await readStoryPictures(data({ portfolio: [{ symbol: 'TXN' }] }), live, NOW);
  expect(pictures.session).toBeNull();
  expect(pictures.lines).toEqual({});
  expect(pictures.yield10y?.level).toBe(4.31);
  expect(Object.keys(pictures.quotes)).toEqual(['TXN']);
});
