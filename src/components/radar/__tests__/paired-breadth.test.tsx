// @vitest-environment jsdom
/** The same synthetic scan reaches the published daily pulse, the rolling scan and the figures Ask is given and checked by. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RadarList } from '@/components/radar/RadarList';
import { MarketReadView } from '@/components/updates/MarketReadView';
import { checkBreadth } from '@/lib/ai/breadth';
import { demoDashboardData } from '@/lib/demo-data';
import type { LiveSessionBar } from '@/lib/live-signals';
import { assembleFacts } from '@/lib/updates/facts';
import { forgetLastReadForTests, latestReadForPage, type LatestRead } from '@/lib/updates/last-read';
import { composeSoloRead } from '@/lib/updates/solo-read';
import type { SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const store = vi.hoisted(() => ({ loadLatestRead: vi.fn(), loadFacts: vi.fn() }));
vi.mock('@/lib/updates/store', () => store);
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(),
}));

const now = new Date('2026-12-23T22:10:00Z');
const bar = (day: number, close: number): LiveSessionBar => ({
  time: `2026-12-${day}T21:00:00Z`, close, score: 55, status: 'no_signal', volumeRatio: 1,
});
function scan(day: number, up: number, down: number) {
  // One sub-threshold change (0.02%) and one missing previous close per group.
  const moves = [...Array<number>(up).fill(2), ...Array<number>(down).fill(-1), 0.02, null];
  return moves.map((move, i) => {
    const symbol = `X${day}N${i}`;
    const session = bar(day, 100 + (move ?? 0));
    const prior = bar(day - 1, move === null ? 0 : 100);
    const signal: SignalRow = {
      ...demoDashboardData.signals[0]!, symbol, companyName: symbol, sample: false,
      close: session.close, priceChange1d: move ?? Number.NaN, score: session.score, status: session.status,
      lastUpdated: session.time, priceDay: session.time.slice(0, 10), priceFinal: true, scoredOn: 'daily',
    };
    return { signal, name: { symbol, category: 'industrials' }, live: { symbol, session, prior } };
  });
}
const today = scan(23, 46, 14);
const earlier = scan(22, 22, 13);

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
  forgetLastReadForTests();
});
afterEach(() => {
  cleanup();
  forgetLastReadForTests();
  vi.clearAllMocks();
});

it.each([false, true])('accounts for every measured, flat and unread name on both screens (mixed days %s)', async (mixed) => {
  const rows = mixed ? [...today, ...earlier] : today;
  const result = assembleFacts(rows, now.toISOString());
  if (!result.ok) throw new Error('fixture must cover the session');
  const { facts } = result;
  expect(facts.listed).toBe(rows.length);
  expect(facts.rows).toHaveLength(62);
  expect(result.waiting?.length ?? 0).toBe(mixed ? 37 : 0);
  store.loadLatestRead.mockResolvedValue({
    kind: 'market_read', session: facts.session, factsHash: facts.hash, publishedAt: now.toISOString(),
    figures: [], prose: null, proseNote: null, writer: null,
  });
  store.loadFacts.mockResolvedValue(facts);
  const load = () => latestReadForPage(now, async () => 'unreadable', '2026-12-23');
  const paired = (latest: LatestRead, unavailable: boolean) => (
    <>
      <MarketReadView available read={latest.read} failed={latest.failed} now={now} view={latest.figures?.view} />
      <RadarList signals={rows.map((row) => row.signal)} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]}
        solo={false} readAt={now.toISOString()} readToday unavailable={unavailable} />
    </>
  );
  const pulse = () => {
    const region = within(screen.getByRole('region', { name: 'Pulse' }));
    expect(region.getByText(`62 ${mixed ? 'of 99 ' : ''}names read · 1 flat · 1 without a move reading`)).toBeTruthy();
    expect(region.getByRole('img', { name: '46 higher, 14 lower, 1 flat' })).toBeTruthy();
  };
  const good = await load();
  const { rerender } = render(paired(good, false));
  pulse();
  const strip = screen.getByRole('region', { name: 'Movers strip' });
  const radar = within(strip);
  expect(radar.getByText(mixed ? "each name's last session" : 'Wed 23 Dec close')).toBeTruthy();
  expect(radar.getByText(mixed ? '68 up · 27 down' : '46 up · 14 down')).toBeTruthy();
  const summary = mixed ? '99 scanned · 2 flat · 2 unread' : '62 scanned · 1 flat · 1 unread';
  expect(radar.getByText(summary).closest('[hidden]')).toBeNull();
  expect(strip.querySelectorAll('[data-mover]')).toHaveLength(mixed ? 97 : 61);
  expect(strip.querySelectorAll('[data-side="flat"]')).toHaveLength(mixed ? 2 : 1);
  for (const row of rows.filter((item) => !Number.isFinite(item.signal.priceChange1d))) {
    expect(strip.querySelector(`[data-mover="${row.signal.symbol}"]`)).toBeNull();
    expect(radar.getByText(/^No move was read for /).textContent).toContain(row.signal.symbol);
  }

  // Ask is given the same session in words. The name with no previous close is neither a rise nor flat there.
  const solo = composeSoloRead(facts);
  const lines = solo.figures[0]!.lines;
  expect(lines.slice(0, 2)).toEqual([`62 of ${rows.length} listed names read.`, '46 closed higher, 14 lower, 1 flat.']);
  expect(solo.view).toMatchObject({ names: 62, listed: rows.length, up: 46, down: 14, flat: 1 });
  const checked = checkBreadth('Most names fell.', `- The session: ${lines.join(' ')}`);
  expect(checked.corrected).toBe(1);
  expect(checked.text).toContain('46 rose, 14 fell and 1 was flat.');

  // An unavailable Radar scan clears its strip. Updates keeps only the verified edition.
  store.loadLatestRead.mockRejectedValueOnce(new Error('simulated timeout'));
  const saved = await load();
  expect(saved.figures).toEqual(good.figures);
  rerender(paired(saved, true));
  pulse();
  expect(screen.getByText(/Saved read for Wed 23 Dec/)).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Movers strip' })).toBeNull();
  expect(screen.getByText('Data unavailable')).toBeTruthy();
  rerender(paired(await load(), false));
  pulse();
  expect(screen.queryByText(/Saved read for Wed 23 Dec/)).toBeNull();
  expect(screen.getByText(summary)).toBeTruthy();
});
