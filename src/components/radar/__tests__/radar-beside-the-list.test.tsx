// @vitest-environment jsdom
/**
 * Today's scan with a name open beside its list on a laptop (explore-radar-v3.html): where the reader's place, their
 * filters and the cursor are after a second pick, a new sort, Back and Forward, and whose closes are drawn. And the
 * reasons under a row agree with the list's own filters. Lyra-check-b wrote these while reading the change.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { RadarList } from '@/components/radar/RadarList';
import { scanReasons } from '@/components/radar/scan-reasons';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow, SignalStatus } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const base = demoDashboardData.signals[0]!;
/** A made-up US company scored on daily closes. 23 Dec 2026 is a Wednesday, and its session is finished. */
const daily = (symbol: string, score: number, status: SignalStatus, extra: Partial<SignalRow> = {}): SignalRow => ({
  ...base,
  symbol,
  companyName: `${symbol} Robotics`,
  score,
  status,
  scoreDelta: 0,
  close: 84.1,
  priceChange1d: 1.84,
  priceDay: '2026-12-23',
  priceFinal: true,
  rsi: 60,
  histDelta: -0.1,
  distanceFromLow: 30,
  priceVsSma200: -4,
  volumeRatio: 1,
  sample: false,
  scoredOn: 'daily',
  scoredDay: '2026-12-23',
  lastUpdated: '2026-12-23T22:05:00Z',
  ...extra,
});

const SIGNALS: SignalRow[] = [
  daily('NWRX', 91, 'strong_setup', { rsi: 44.2, volumeRatio: 1.6, distanceFromLow: 4, histDelta: 0.2, priceVsSma200: 3 }),
  daily('KSLX', 77, 'watchlist_setup', { histDelta: 0.3 }),
  daily('QTMX', 63, 'no_signal'),
  daily('FLTX', 41, 'no_signal', { priceVsSma200: 0 }),
];

/** `count` days ending on `last`, one a day, as /api/holdings/closes sends them. */
function yearOf(last: string, count: number, from = 100) {
  const end = Date.parse(`${last}T00:00:00Z`);
  const dates = Array.from({ length: count }, (_, at) => new Date(end - (count - 1 - at) * 86_400_000).toISOString().slice(0, 10));
  return { dates, closes: dates.map((_, at) => from + at / 10), lastDayFinished: true };
}

const draw = (props: Partial<Parameters<typeof RadarList>[0]> = {}) =>
  render(<RadarList signals={SIGNALS} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} mode="supabase" readAt="2026-12-23T22:05:00Z" readToday={false} {...props} />);
const rowOf = (symbol: string) => screen.getByText(symbol, { selector: '.truncate' }).closest('li') as HTMLElement;

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
  closesRead.mockReset();
  closesRead.mockResolvedValue({ NWRX: yearOf('2026-12-23', 366) });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in this test'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const laptop = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
const press = (symbol: string) => fireEvent.click(rowOf(symbol).querySelector('button')!);
const view = (name: RegExp) => screen.getByRole('group', { name });
const chip = (name: string) => within(document.querySelector('[aria-label="Which names"]') as HTMLElement).getByText(name);
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 60)); });
const sortBy = async (words: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Filter and sort' }));
  const sheet = screen.getByRole('dialog', { name: 'Filter and sort' });
  fireEvent.click(within(sheet).getByText(words));
  fireEvent.click(within(sheet).getByRole('button', { name: /^Show \d+ names?$/ }));
  await settle();
};

describe('beside the list on a laptop', () => {
  beforeEach(() => {
    laptop();
    closesRead.mockImplementation((symbol: string) => Promise.resolve({ [symbol]: yearOf('2026-12-23', 366, symbol === 'KSLX' ? 500 : 100) }));
  });

  it('a second name starts at its top', async () => {
    draw(); await settle();
    press('NWRX'); await settle();
    const column = view(/^Why NWRX/);
    column.scrollTop = 600;
    press('KSLX'); await settle();
    expect(view(/^Why KSLX/).scrollTop).toBe(0);
  });

  it('a filter changed while a name is open is there on the way back from its own page', async () => {
    const first = draw(); await settle();
    press('NWRX'); await settle();
    fireEvent.click(chip('Strong')); await settle();
    expect(screen.queryByText('QTMX', { selector: '.truncate' })).toBeNull();
    first.unmount();
    draw(); await settle();
    expect(screen.queryByText('QTMX', { selector: '.truncate' })).toBeNull();
  });

  it('Back lands on the row of the name that was open, after a new sort', async () => {
    draw(); await settle();
    press('NWRX'); await settle();
    await sortBy('Ticker, A to Z');
    fireEvent.click(within(view(/^Why NWRX/)).getByRole('button', { name: /back/i })); await settle();
    expect(screen.queryByRole('group', { name: /^Why/ })).toBeNull();
    expect((document.activeElement?.closest('li')?.textContent ?? 'nothing').slice(0, 24)).toContain('NWRX');
  });

  async function reopenSeventh(missing: boolean) {
    const signals = ['ZETA', 'FOXT', 'BRAV', 'ECHO', 'DELT', 'CHAR', 'ALFA'].map((symbol) => {
      const first = symbol === 'ZETA';
      const gap = missing && first;
      const scoreBreakdown = { rsiScore: 25, macdScore: first ? 17 : 16, priceLocationScore: 15, trendScore: 5, volumeScore: 15 };
      const before = { ...scoreBreakdown, rsiScore: 0, macdScore: first ? 30 : 29, volumeScore: 10 };
      return daily(symbol, first ? 77 : 76, 'strong_setup', {
        scoreBreakdown, scoreDelta: gap ? 25 : 17,
        dailyComparison: gap ? null : { symbol, from: '2026-12-22', to: '2026-12-23', before },
      });
    });
    draw({ signals }); await settle();
    press('ZETA'); await settle();
    await sortBy('Biggest score change');
    expect(screen.queryByText('ZETA', { selector: 'li > button .truncate' })).toBeNull();
    fireEvent.click(within(view(/^Why ZETA/)).getByRole('button', { name: /back/i })); await settle();
    const order = within(screen.getByRole('region', { name: 'Biggest score change first' }));
    expect(order.getAllByRole('button').map((button) => button.querySelector('.truncate')?.textContent))
      .toEqual(['ALFA', 'BRAV', 'CHAR', 'DELT', 'ECHO', 'FOXT', 'ZETA']);
    expect(document.activeElement).toBe(rowOf('ZETA').querySelector('button'));
    // jsdom does not generate a native button click from an Enter key event.
    fireEvent.click(document.activeElement!); await settle();
    expect(new URL(window.location.href).searchParams.get('name')).toBe('ZETA');
    expect(view(/^Why ZETA scored 77/).textContent).toContain(missing ? 'no comparable prior score' : 'up 17 since the previous trading day');
  }

  it('Back reveals and reopens a tied mover beyond the six shown', () => reopenSeventh(false));
  it('Back keeps an unpaired rise behind measured movers when reopening', () => reopenSeventh(true));

  for (const [filter, action] of [['Strong', 'Filter and sort'], ['Portfolio', 'Show all 4']] as const) {
    it(`Back focuses ${action} when ${filter} hides the open name, and Enter activates it`, async () => {
      draw(); await settle();
      press('QTMX'); await settle();
      fireEvent.click(chip(filter)); await settle();
      const back = within(view(/^Why QTMX/)).getByRole('button', { name: /back/i });
      back.focus();
      fireEvent.click(back); await settle();
      expect(chip(filter).getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('QTMX', { selector: 'li > button .truncate' })).toBeNull();
      const button = screen.getByRole('button', { name: action });
      expect(document.activeElement).toBe(button);
      // Supply the native Enter click that jsdom omits.
      if (fireEvent.keyDown(button, { key: 'Enter' })) fireEvent.click(button);
      fireEvent.keyUp(button, { key: 'Enter' });
      await settle();
      expect(new URL(window.location.href).searchParams.get('name')).toBeNull();
      if (filter === 'Strong') expect(screen.getByRole('dialog', { name: action })).toBeTruthy();
      else expect(rowOf('QTMX')).toBeTruthy();
    });
  }

  it('Back with nothing changed lands on the row of the name that was open', async () => {
    draw(); await settle();
    press('QTMX'); await settle();
    fireEvent.click(within(view(/^Why QTMX/)).getByRole('button', { name: /back/i })); await settle();
    expect((document.activeElement?.closest('li')?.textContent ?? 'nothing').slice(0, 24)).toContain('QTMX');
  });

  it('one name never has another name\'s closes under it, even for a moment', async () => {
    draw(); await settle();
    press('NWRX'); await settle();
    const seen: string[] = [];
    const watch = new MutationObserver((records) => records.forEach((record) => seen.push(record.oldValue ?? '')));
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-label'], attributeOldValue: true });
    press('KSLX'); await settle();
    watch.disconnect();
    expect(seen.filter((words) => /^KSLX daily closes/.test(words) && !/US\$5\d\d/.test(words))).toEqual([]);
  });

  it('opened by its address on a laptop, the name has the focus as it has on a phone', async () => {
    window.history.replaceState(null, '', '/radar?name=NWRX');
    draw(); await settle();
    expect(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName).toBe('Why NWRX scored 91');
  });

  it('Back closes the name after two were picked, and Forward opens the second', async () => {
    draw(); await settle();
    press('NWRX'); await settle();
    press('KSLX'); await settle();
    window.history.back(); await settle();
    expect(screen.queryByRole('group', { name: /^Why/ })).toBeNull();
    window.history.forward(); await settle();
    expect(view(/^Why KSLX/)).toBeTruthy();
  });

  it('the same name pressed twice asks once and adds no entry', async () => {
    draw(); await settle();
    press('NWRX'); await settle();
    const entries = window.history.length;
    press('NWRX'); await settle();
    expect(window.history.length).toBe(entries);
    expect(closesRead).toHaveBeenCalledTimes(1);
  });

  it('a late answer for the first name never replaces the second', async () => {
    let late: (value: unknown) => void = () => {};
    closesRead.mockImplementation((symbol: string) => (symbol === 'NWRX' ? new Promise((done) => { late = done; }) : Promise.resolve({ KSLX: yearOf('2026-12-23', 366, 500) })));
    draw(); await settle();
    press('NWRX'); await settle();
    press('KSLX'); await settle();
    late({ NWRX: yearOf('2026-12-23', 366, 100) }); await settle();
    expect(screen.getByRole('img', { name: /^KSLX daily closes over a month, from US\$53/ })).toBeTruthy();
  });
});

describe('on a phone', () => {
  it('opened by its address, the name has the focus', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    window.history.replaceState(null, '', '/radar?name=NWRX');
    draw(); await settle();
    expect(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName).toBe('Why NWRX scored 91');
  });
});

describe('reasons agree with the filters', () => {
  it('over made-up readings, a reason is given exactly when its filter keeps the row', () => {
    const RSI = [34.99, 35, 35.4, 49.6, 50, 50.01, Number.NaN];
    const DELTA = [-0.1, 0, 0.0001, Number.NaN];
    const LOW = [0, 0.2, 0.5, 9.6, 10, 10.01, Number.NaN];
    const LONG = [-0.01, 0, 5, Number.NaN];
    const wrong: string[] = [];
    let rows = 0;
    for (const rsi of RSI) for (const histDelta of DELTA) for (const distanceFromLow of LOW) for (const priceVsSma200 of LONG) {
      rows += 1;
      const words = scanReasons(daily('NWRX', 91, 'strong_setup', { rsi, histDelta, distanceFromLow, priceVsSma200 }), 'supabase', false).map((reason) => (typeof reason === 'string' ? reason : reason.short));
      const has = (start: RegExp) => words.some((word) => start.test(word));
      if (has(/^Selling/) !== (rsi >= 35 && rsi <= 50)) wrong.push(`rsi ${rsi}`);
      if (has(/^Momentum/) !== histDelta > 0) wrong.push(`delta ${histDelta}`);
      if (has(/60-day low$/) !== distanceFromLow <= 10) wrong.push(`low ${distanceFromLow}`);
      if (has(/^Above its 200/) !== priceVsSma200 >= 0) wrong.push(`200 ${priceVsSma200}`);
      if (words.some((word) => /NaN|undefined/.test(word))) wrong.push(words.join('|'));
    }
    expect(rows).toBe(784);
    expect([...new Set(wrong)]).toEqual([]);
  });
});
