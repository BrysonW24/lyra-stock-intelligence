// @vitest-environment jsdom
/**
 * What Lyra found as explore-findings-v3.html draws it: each finding a stock row with its price, the day's move and a
 * 30-day line, and the opened finding's price over daily closes with a dot on the day of its evidence.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes, ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ inv: null as string | null }));
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/findings',
  useSearchParams: () => new URLSearchParams(nav.inv ? { inv: nav.inv } : {}),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { foundWords, markedDay } from '@/components/findings/FindingCard';
import { FindingsFeed } from '@/components/findings/FindingsFeed';
import { rowCloses } from '@/components/radar/useRowCloses';
import { InvestigationDrawerStack } from '@/components/findings/InvestigationDrawerStack';
import { demoDashboardData } from '@/lib/demo-data';
import { DEMO_FINDINGS, EXAMPLE_CLOSES } from '@/lib/findings/demo-findings';
import { findingFromEvent } from '@/lib/findings/from-events';
import { encodeStack } from '@/lib/findings/stack';
import type { Finding } from '@/lib/findings/types';
import type { ScanLines } from '@/lib/watch-lines';
import type { SignalRow } from '@/types/scanner';

const alert = (symbol: string | null, title: string, created_at = '2026-12-10T02:00:00Z', id = `e-${symbol}`): Finding =>
  findingFromEvent({ id, type: 'signal_alert', title, body: 'Volume confirming.', symbol, created_at, payload: { signal_score: 77 } });

/** Today's scan row for a made-up US company. 23 Dec 2026 is a Wednesday, and its session is finished. */
const scanned = (symbol: string, extra: Partial<SignalRow> = {}): SignalRow => ({
  ...demoDashboardData.signals[0]!,
  symbol,
  companyName: `${symbol} Robotics`,
  close: 84.1,
  priceChange1d: 1.84,
  priceDay: '2026-12-23',
  priceFinal: true,
  sample: false,
  scoredOn: 'daily',
  scoredDay: '2026-12-23',
  lastUpdated: '2026-12-23T22:05:00Z',
  ...extra,
});

/** Weekday closes ending on `last`, oldest first, as /api/holdings/closes sends them. */
function weekdays(last: string, count: number, from = 100) {
  const dates: string[] = [];
  for (let at = Date.parse(`${last}T00:00:00Z`); dates.length < count; at -= 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) dates.unshift(day.toISOString().slice(0, 10));
  }
  return { dates, closes: dates.map((_, at) => from + at / 10), lastDayFinished: true };
}

const FINDINGS = [alert('XQTM', 'XQTM strong setup'), alert('XNWR', 'XNWR: your level'), alert('XOUT', 'XOUT score jump')];
const SIGNALS = [scanned('XQTM'), scanned('XNWR', { close: 31.2, priceChange1d: -0.42 })];
const rowOf = (symbol: string) => screen.getByText(symbol, { selector: '.truncate' }).closest('li') as HTMLElement;
const tagsOf = (symbol: string) => [...rowOf(symbol).querySelectorAll('[data-reasons] > *')].map((tag) => tag.textContent);
const open = (finding: Finding, extra: Partial<Parameters<typeof InvestigationDrawerStack>[0]> = {}) =>
  render(<InvestigationDrawerStack finding={finding} stack={[{ type: 'finding', id: finding.id }]} onPush={() => {}} onBack={() => {}} onClose={() => {}} {...extra} />);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T00:00:00Z'), toFake: ['Date'] });
  closesRead.mockReset();
  closesRead.mockImplementation((symbol: string) => Promise.resolve({ [symbol]: weekdays('2026-12-23', 262) }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  nav.inv = null;
});

describe('a finding is a stock row', () => {
  it("leads with the name's price and the day's move from today's scan, then what was found as tags", () => {
    render(<FindingsFeed findings={FINDINGS} signals={SIGNALS} mode="supabase" />);
    const row = rowOf('XQTM');
    expect(within(row).getByText('US$84.10')).toBeTruthy();
    expect(within(row).getByText('+1.8% Wed').className).toContain('text-positive');
    expect(within(row).getByText('XQTM Robotics')).toBeTruthy();
    expect(tagsOf('XQTM')).toEqual(['Not reviewed', 'Strong setup']);
    expect(within(rowOf('XNWR')).getByText('-0.4% Wed').className).toContain('text-negative');
    expect(tagsOf('XNWR')).toEqual(['Not reviewed', 'Your level']);
    expect(screen.getByRole('heading', { name: '3 findings' })).toBeTruthy();
    // The prices bring their source with them.
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')!.textContent).toBe('Built from your alerts. Prices: Yahoo Finance. How it works');
  });

  it("marks the company's theme after the status, by that theme's icon, and leaves a name in none as it was", () => {
    render(<FindingsFeed findings={FINDINGS} signals={SIGNALS} mode="supabase" themes={{ XQTM: { slug: 'space-economy', name: 'Space Economy', label: 'Space' } }} />);
    expect(tagsOf('XQTM')).toEqual(['Not reviewed', 'SpaceTheme: Space Economy', 'Strong setup']);
    expect(rowOf('XQTM').querySelector('[data-reasons] svg.lucide-rocket')).not.toBeNull();
    expect(tagsOf('XNWR')).toEqual(['Not reviewed', 'Your level']);
  });

  it("gives a name today's scan does not hold its own last close and line, and never an example's price", async () => {
    render(<FindingsFeed findings={FINDINGS} signals={[...SIGNALS, scanned('XOUT', { sample: true, close: 12 })]} mode="supabase" />);
    expect(rowOf('XOUT').textContent).not.toMatch(/US\$|%/);
    expect(await within(rowOf('XOUT')).findByText('US$126.10')).toBeTruthy();
    expect(within(rowOf('XOUT')).getByText(/^\+0\.1% /)).toBeTruthy();
    expect(rowOf('XOUT').querySelector('svg [data-line="up"]')).not.toBeNull();
    expect(tagsOf('XOUT')).toEqual(['Not reviewed', 'Score jump']);
    // Asked for by ticker, and only for the name the scan does not hold.
    expect(closesRead.mock.calls).toEqual([['XOUT', '1y']]);
  });

  it('leaves the price and the line out when the closes cannot be read', async () => {
    closesRead.mockResolvedValue(null);
    render(<FindingsFeed findings={[FINDINGS[2]!]} />);
    await waitFor(() => expect(closesRead).toHaveBeenCalled());
    expect(rowOf('XOUT').textContent).not.toMatch(/US\$|%/);
    expect(rowOf('XOUT').querySelector('svg [data-line]')).toBeNull();
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')!.textContent).toBe('Built from your alerts · How it works');
    expect((await screen.findByText('Prices could not be read just now.')).getAttribute('role')).toBe('status');
    fireEvent.click(screen.getByRole('button', { name: 'Try again to read the prices' }));
    await waitFor(() => expect(closesRead).toHaveBeenCalledTimes(2));
  });

  it("names the day of a last close by its weekday, or its date once a week has passed", () => {
    const series = { currency: 'USD', points: [{ date: '2026-12-22', value: 100 }, { date: '2026-12-23', value: 98 }] };
    expect(rowCloses(series, Date.parse('2026-12-27T04:00:00Z'))!.price).toEqual({ value: 'US$98.00', sub: '-2.0% Wed', tone: 'down' });
    expect(rowCloses(series, Date.parse('2027-01-20T04:00:00Z'))!.price.sub).toBe('-2.0% 23 Dec');
    expect(rowCloses({ currency: 'USD', points: [] }, 0)).toBeNull();
    // One close is a price with no move, never +0.0%.
    expect(rowCloses({ currency: 'USD', points: [series.points[1]!] }, Date.parse('2026-12-27T04:00:00Z'))!.price).toEqual({ value: 'US$98.00', sub: 'Wed', tone: 'flat' });
  });

  it('draws the lines on one scale once they are read, and says the span once', async () => {
    closesRead.mockResolvedValue(null);
    const lines: ScanLines = {
      XQTM: { closes: [100, 104, 120], to: '2026-12-23' },
      XNWR: { closes: [50, null, 45], to: '2026-12-23' },
    };
    render(<FindingsFeed findings={FINDINGS} signals={SIGNALS} mode="supabase" lines={Promise.resolve(lines)} />);
    const span = document.querySelector('[data-lines-span]')!;
    expect(span.getAttribute('aria-hidden')).toBe('true');
    await waitFor(() => expect(rowOf('XQTM').querySelector('svg [data-line="up"]')).not.toBeNull());
    expect(rowOf('XNWR').querySelector('svg [data-line="down"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-lines-span]')).toHaveLength(1);
    expect(document.querySelector('[data-lines-span]')!.textContent).toBe('lines show 30 days, -10% to +20%');
  });

  it('shows an example its made-up price, with no day, and its made-up line', () => {
    render(<FindingsFeed />);
    for (const { symbol } of DEMO_FINDINGS) {
      const row = rowOf(symbol!);
      expect(row.querySelector('[data-mark="example"]')).not.toBeNull();
      expect(row.textContent).toMatch(/US\$\d+\.\d\d[+-]\d+\.\d%/);
      expect(row.textContent).not.toMatch(/today|Mon|Tue|Wed|Thu|Fri/);
      expect(row.querySelector('svg [data-line]')).not.toBeNull();
    }
    expect(closesRead).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')!.textContent).toBe('Examples written by hand · How it works');
  });

  it('leads a finding about no one company with what was found', () => {
    render(<FindingsFeed findings={[alert(null, 'Space launches are picking up', undefined, 'e-theme')]} />);
    const row = screen.getByText('Space launches are picking up').closest('li')!;
    expect(within(row).getByText('Not reviewed')).toBeTruthy();
    expect(within(row).getByText('Found 10 Dec')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '1 finding' })).toBeTruthy();
  });

  it("takes the ticker off a title that starts with it, and nothing off another name's", () => {
    const titled = (symbol: string | null, title: string) => foundWords(alert(symbol, title));
    expect(titled('XQTM', 'XQTM strong setup')).toBe('Strong setup');
    expect(titled('XQTM', 'XQTM: your level')).toBe('Your level');
    expect(titled('XQTM', 'xqtm strong setup')).toBe('Strong setup');
    expect(titled('XQT', 'XQTM strong setup')).toBe('XQTM strong setup');
    expect(titled('XQTM', 'XQTM')).toBe('XQTM');
    expect(titled('XQTM', 'Volume jumped at XQTM')).toBe('Volume jumped at XQTM');
    expect(titled(null, 'Space is picking up')).toBe('Space is picking up');
  });
});

describe('the scores on a generated view', () => {
  it.each([
    { stamp: '2026-12-10T22:00:00Z', example: false, credit: "Lyra's scan, 11 Dec" },
    { stamp: '', example: false, credit: "Lyra's scan, day not known" },
    { stamp: '2026-12-10T22:00:00Z', example: true, credit: null },
  ])('dates the saved score from $stamp (example: $example) even on a local fallback', async ({ stamp, example, credit }) => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    try {
      const finding = alert('XQTM', 'XQTM strong setup', stamp);
      open(finding, { example, stack: [{ type: 'genui', id: finding.id, title: 'Generated view' }] });
      const grid = (await screen.findByText('Score breakdown')).parentElement!;
      expect(within(grid).getByText('Setup score').parentElement!.textContent).toBe('Setup score77');
      if (credit) expect(within(grid).getByText(credit)).toBeTruthy();
      else expect(grid.textContent).not.toContain("Lyra's scan");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the price on an opened finding', () => {
  it("marks the day it was found on the name's own closes, under the scan's price", async () => {
    open(FINDINGS[0]!, { signal: SIGNALS[0], mode: 'supabase' });
    const card = screen.getByRole('region', { name: 'Price' });
    expect(within(card).getByText('US$84.10')).toBeTruthy();
    expect(within(card).getByText('+1.8%')).toBeTruthy();
    const chart = await within(card).findByRole('img', { name: /^XQTM daily closes over a month, .*, with 10 Dec, Found marked at US\$125\.20$/ });
    expect(chart).toBeTruthy();
    expect(card.querySelector('[data-event]')).not.toBeNull();
    expect(card.querySelector('[data-pin-label]')!.textContent).toBe('10 DecFound');
    expect(card.querySelector('[data-price-source]')!.textContent).toBe('Daily closes: Yahoo Finance, to Wed 23 Dec');
    expect(closesRead).toHaveBeenCalledWith('XQTM', '1y');
  });

  it('opens on the shortest range that holds the day, and a day before a year of closes has no dot', async () => {
    open(alert('XQTM', 'XQTM strong setup', '2026-10-20T02:00:00Z'), { signal: SIGNALS[0], mode: 'supabase' });
    await screen.findByRole('img', { name: /over three months, .*20 Oct, Found marked/ });
    expect(screen.getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true');
    cleanup();
    open(alert('XQTM', 'XQTM strong setup', '2025-06-02T02:00:00Z'), { signal: SIGNALS[0], mode: 'supabase' });
    const chart = await screen.findByRole('img', { name: /over a month/ });
    expect(chart.getAttribute('aria-label')).not.toContain('marked');
    expect(document.querySelector('[data-event]')).toBeNull();
  });

  it('draws no dot for a day after the newest close, and moves none to the edge', async () => {
    open(alert('XQTM', 'XQTM strong setup', '2026-12-26T02:00:00Z'), { signal: SIGNALS[0], mode: 'supabase' });
    const chart = await screen.findByRole('img', { name: /over a month/ });
    expect(chart.getAttribute('aria-label')).not.toContain('marked');
    expect(document.querySelector('[data-event]')).toBeNull();
  });

  it("puts a weekend's finding on Monday's close, under its own day", async () => {
    // Sat 12 Dec 2026: the first close from then on is Mon 14 Dec's.
    open(alert('XQTM', 'XQTM strong setup', '2026-12-12T03:00:00Z'), { signal: SIGNALS[0], mode: 'supabase' });
    await screen.findByRole('img', { name: /with 12 Dec, Found marked at US\$125\.40$/ });
  });

  it("leads with the last close, and its day, for a name today's scan does not hold", async () => {
    open(FINDINGS[2]!);
    const card = screen.getByRole('region', { name: 'Price' });
    expect(await within(card).findByText('Last close')).toBeTruthy();
    expect(within(card).getByText('US$126.10')).toBeTruthy();
    expect(within(card).getByText('+0.1%').parentElement!.textContent).toContain('Wed 23 Dec');
  });

  it('dates the single known close when there are too few closes for a chart', async () => {
    closesRead.mockResolvedValue({ XOUT: weekdays('2026-12-23', 1) });
    open(FINDINGS[2]!);
    expect(await screen.findByText('Too few closes to draw this range.')).toBeTruthy();
    expect(screen.getByText('Last close: Yahoo Finance, Wed 23 Dec')).toBeTruthy();
  });

  it('says the closes are unavailable, and makes up no price', async () => {
    closesRead.mockResolvedValue(null);
    open(FINDINGS[2]!);
    expect(await screen.findByText('Data unavailable')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Price' }).textContent).not.toContain('US$');
    expect(document.querySelector('[data-price-source]')).toBeNull();
  });

  it('draws an example from its made-up month, says so, and asks for nothing', () => {
    nav.inv = encodeStack([{ type: 'finding', id: DEMO_FINDINGS[0]!.id }]);
    render(<FindingsFeed />);
    const card = within(screen.getByRole('dialog')).getByRole('region', { name: 'Price' });
    expect(within(card).getByText('US$20.51')).toBeTruthy();
    // The award's day, 14 Jun 2026, is a Sunday: the dot sits on Monday's close.
    expect(within(card).getByRole('img', { name: /with 14 Jun, Contract marked at US\$19\.60$/ })).toBeTruthy();
    expect(card.querySelector('[data-price-source]')!.textContent).toBe('Made-up closes, for the example');
    expect(within(card).queryByRole('radiogroup')).toBeNull();
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('has no price card for a finding about no one company, which heads with what was found', () => {
    open(alert(null, 'Space launches are picking up'));
    expect(screen.queryByRole('region', { name: 'Price' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Space launches are picking up' })).toBeTruthy();
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('marks the day a record happened before the day of a reading, and none where no day is known', () => {
    const [orbital, voice] = DEMO_FINDINGS;
    expect(markedDay(orbital!)).toEqual({ date: '2026-06-14', title: '14 Jun', detail: 'Contract' });
    expect(markedDay(voice!)).toEqual({ date: '2026-06-17', title: '17 Jun', detail: 'Scan' });
    expect(markedDay(alert('XQTM', 'XQTM strong setup', ''))).toBeUndefined();
  });

  it('has one made-up close a day for each example', () => {
    for (const { symbol } of DEMO_FINDINGS) {
      const { points } = EXAMPLE_CLOSES[symbol!]!;
      expect(points).toHaveLength(23);
      expect(points.every((point) => Number.isFinite(point.value) && point.value > 0)).toBe(true);
    }
  });
});

describe('on a laptop the opened finding sits beside the list', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/findings');
  });

  it('keeps the list in use, marks the open row, and holds nothing still', () => {
    nav.inv = encodeStack([{ type: 'finding', id: FINDINGS[0]!.id }]);
    render(<FindingsFeed findings={FINDINGS} signals={SIGNALS} mode="supabase" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    const opened = screen.getByRole('region', { name: 'Investigation detail' });
    expect(within(opened).getByRole('heading', { level: 2, name: 'XQTM' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('');
    const row = document.querySelector('li[data-picked]')!;
    expect(row.textContent).toContain('XQTM');
    expect(document.querySelectorAll('li[data-picked]')).toHaveLength(1);
    // Another row opens in its place: nothing covers the list.
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    expect(new URLSearchParams(window.location.search).get('inv')).toBe(`finding:${FINDINGS[1]!.id}`);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(new URLSearchParams(window.location.search).get('inv')).toBeNull();
  });

  it('starts each finding at its top, and closing one puts the cursor on its row', () => {
    const feed = () => <FindingsFeed findings={FINDINGS} signals={SIGNALS} mode="supabase" />;
    const show = (rerender: (ui: ReactElement) => void, finding: Finding | null) => {
      nav.inv = finding ? encodeStack([{ type: 'finding', id: finding.id }]) : null;
      act(() => rerender(feed()));
    };
    const { rerender } = render(feed());
    show(rerender, FINDINGS[0]!);
    const opened = screen.getByRole('region', { name: 'Investigation detail' });
    expect(document.activeElement).toBe(within(opened).getByRole('button', { name: 'Back' }));
    opened.scrollTop = 600;
    show(rerender, FINDINGS[1]!);
    const second = screen.getByRole('region', { name: 'Investigation detail' });
    expect(within(second).getByRole('heading', { level: 2, name: 'XNWR' })).toBeTruthy();
    expect(second.scrollTop).toBe(0);
    show(rerender, null);
    expect(document.activeElement?.closest('li')).toBe(rowOf('XNWR'));
  });
});
