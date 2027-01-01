// @vitest-environment jsdom
/**
 * Today's scan as explore-radar-v3.html draws it: the scan as one bar, a 30-day line and the engine's reasons on
 * every row, and the price over a dated chart on the opened name. On a laptop the name sits beside the list.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { ChartKeys, SplitBar } from '@/components/ScreenKitCharts';
import { OpenedPrice } from '@/components/radar/OpenedPrice';
import { RadarList } from '@/components/radar/RadarList';
import { scanReasons } from '@/components/radar/scan-reasons';
import { demoDashboardData } from '@/lib/demo-data';
import type { ScanLines } from '@/lib/watch-lines';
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
/** The words on each reason's chip. A chip with a longer form carries that too, for a screen reader alone. */
const reasonsOf = (symbol: string) => [...rowOf(symbol).querySelectorAll('[data-reasons] > *')].map((tag) => (tag.querySelector('[aria-hidden]') ?? tag).textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T00:00:00Z'), toFake: ['Date'] });
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
  closesRead.mockReset();
  closesRead.mockResolvedValue({ NWRX: yearOf('2026-12-23', 366) });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in this test'))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the scan as one bar', () => {
  it('splits every scanned name into strong, forming and neither, to scale, and names the three', () => {
    draw();
    const card = screen.getByRole('region', { name: 'Setting up' });
    expect(card.textContent).toContain('1strong');
    expect(within(card).getByText('1 forming · 2 neither')).toBeTruthy();
    const bar = within(card).getByRole('img', { name: '1 strong, 1 forming, 2 neither' });
    expect([...bar.children].map((part) => [part.getAttribute('data-part'), (part as HTMLElement).style.flexGrow])).toEqual([['Strong', '1'], ['Forming', '1'], ['Neither', '2']]);
    expect([...within(card).getByRole('list', { name: 'Parts of the bar' }).children].map((key) => key.textContent)).toEqual(['Strong', 'Forming', 'Neither']);
    // The day the scores are from stays over the figure.
    expect(within(card).getByText('Scored at the Wed 23 Dec close')).toBeTruthy();
  });

  it('leaves a part with no names out of the bar, and still counts it in words', () => {
    draw({ signals: SIGNALS.filter((signal) => signal.status !== 'watchlist_setup') });
    const bar = screen.getByRole('img', { name: '1 strong, 0 forming, 2 neither' });
    expect([...bar.children].map((part) => part.getAttribute('data-part'))).toEqual(['Strong', 'Neither']);
    expect(screen.getByText('0 forming · 2 neither')).toBeTruthy();
  });

  it("counts real names only: an unread name's made-up example row is on the list and in no count", () => {
    draw({ signals: [...SIGNALS, daily('XMPL', 95, 'strong_setup', { sample: true })], solo: true });
    expect(rowOf('XMPL')).toBeTruthy();
    expect(screen.getByRole('img', { name: '1 strong, 1 forming, 2 neither' })).toBeTruthy();
    expect(screen.getByText('1 forming · 2 neither')).toBeTruthy();
    expect(screen.getByText('4 names, by score')).toBeTruthy();
  });

  it('draws the three status colours, and the keys name them in plain words', () => {
    render(
      <>
        <SplitBar label="bar" parts={[{ name: 'a', share: 1, tone: 'positive' }, { name: 'b', share: 1, tone: 'accent' }, { name: 'c', share: 1, tone: 'rest' }]} />
        <ChartKeys label="keys" keys={[{ name: 'Strong', slot: 'positive' }, { name: 'Forming', slot: 'accent' }, { name: 'Neither', slot: 'rest' }, { name: 'NVDA', slot: 0 }]} />
      </>,
    );
    const fills = [...screen.getByRole('img', { name: 'bar' }).children].map((part) => part.className.split(' ').find((name) => name.startsWith('bg-')));
    expect(fills).toEqual(['bg-positive', 'bg-accent', 'bg-line-strong']);
    const keys = [...screen.getByRole('list', { name: 'keys' }).children];
    expect(keys.map((key) => key.querySelector('[aria-hidden]')!.className.split(' ').find((name) => name.startsWith('bg-')))).toEqual(['bg-positive', 'bg-accent', 'bg-line-strong', 'bg-series-1']);
    // A status is said plainly; a series keeps its bold name.
    expect(keys.map((key) => key.lastElementChild!.className.includes('font-semibold'))).toEqual([false, false, false, true]);
  });
});

describe('why a name is on the list', () => {
  it('says the engine\'s own readings under the row, three at most, in the drawing\'s order', () => {
    draw();
    expect(reasonsOf('NWRX')).toEqual(['Selling has eased, RSI 44', 'Volume 1.6x usual', '4% above its 60-day low']);
    expect(reasonsOf('KSLX')).toEqual(['Momentum turning up']);
    // A screen reader hears the average the short words stand for.
    expect(reasonsOf('FLTX')).toEqual(['Above its 200-day line']);
    expect(rowOf('FLTX').textContent).toContain('Above its 200-day average');
    // A name with no reading in any band has no reasons, and is still a row.
    expect(reasonsOf('QTMX')).toEqual([]);
    expect(within(rowOf('QTMX')).getByText('US$84.10')).toBeTruthy();
  });

  it('gives every reading that holds, by the same tests as the list\'s filters', () => {
    const all = scanReasons(SIGNALS[0]!, 'supabase', false);
    expect(all.map((reason) => (typeof reason === 'string' ? reason : reason.short))).toEqual([
      'Selling has eased, RSI 44',
      'Volume 1.6x usual',
      '4% above its 60-day low',
      'Momentum turning up',
      'Above its 200-day line',
    ]);
    // The band's two ends count, as the engine scores them; just outside it does not.
    const eased = (rsi: number) => scanReasons(daily('X', 50, 'no_signal', { rsi }), 'supabase', false).length;
    expect([34.9, 35, 50, 50.1].map(eased)).toEqual([0, 1, 1, 0]);
    // A reading the scan does not have is no reason.
    expect(scanReasons(daily('X', 50, 'no_signal', { rsi: Number.NaN, histDelta: Number.NaN, distanceFromLow: Number.NaN, priceVsSma200: Number.NaN, volumeRatio: Number.NaN }), 'supabase', false)).toEqual([]);
  });

  it('gives none for a row that counts hours, nor for an example whose figures are not shown', () => {
    const strong = SIGNALS[0]!;
    // A stored hourly scan: its 60 and 200 are hours, so "60-day" and "200-day" would not be true.
    expect(scanReasons({ ...strong, scoredOn: 'hourly' }, 'supabase', false)).toEqual([]);
    // Solo reads daily bars whatever the row says.
    expect(scanReasons({ ...strong, scoredOn: 'hourly' }, 'solo', true)).toHaveLength(5);
    expect(scanReasons({ ...strong, sample: true }, 'supabase', false)).toEqual([]);
    expect(scanReasons({ ...strong, sample: true }, 'demo', true)).toHaveLength(5);
  });
});

describe('a 30-day line on every row', () => {
  const closes = (from: number, to: number) => Array.from({ length: 21 }, (_, at) => from + ((to - from) * at) / 20);
  const lines: ScanLines = {
    NWRX: { closes: closes(100, 120), to: '2026-12-23' },
    KSLX: { closes: closes(50, 45), to: '2026-12-23' },
  };

  it('draws each name\'s line on one scale once the closes are read, and says the span once', async () => {
    draw({ lines: Promise.resolve(lines) });
    await waitFor(() => expect(rowOf('NWRX').querySelector('svg [data-line]')).not.toBeNull());
    expect(rowOf('NWRX').querySelector('svg [data-line]')!.getAttribute('data-line')).toBe('up');
    expect(rowOf('KSLX').querySelector('svg [data-line]')!.getAttribute('data-line')).toBe('down');
    // A name whose closes could not be read keeps its room and has no line.
    expect(rowOf('QTMX').querySelector('[data-line-room]')).not.toBeNull();
    expect(rowOf('QTMX').querySelector('svg [data-line]')).toBeNull();
    const span = document.querySelector('[data-lines-span]')!;
    expect(span.textContent).toBe('lines show 30 days, -10% to +20%');
    expect(span.getAttribute('aria-hidden')).toBeNull();
    // The words go with the lines where the kit drops them, under 360 wide.
    expect(span.className).toContain('max-[359px]:hidden');
  });

  it('says nothing about lines while there are none, and keeps the row for the words', () => {
    draw();
    const span = document.querySelector('[data-lines-span]')!;
    expect(span.getAttribute('aria-hidden')).toBe('true');
    expect(span.textContent!.trim()).toBe('');
    expect(document.querySelector('svg [data-line]')).toBeNull();
  });

  it('names the list by the order it is in', () => {
    draw();
    expect(screen.getByRole('heading', { level: 2, name: 'Highest score first' })).toBeTruthy();
    cleanup();
    draw({ readToday: true });
    expect(screen.getByRole('heading', { level: 2, name: 'Highest score today first' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Filter and sort' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Filter and sort' })).getByText('Ticker, A to Z'));
    expect(screen.getByRole('heading', { level: 2, name: 'A to Z' })).toBeTruthy();
  });

  it('draws no line and no line words on built-in examples', () => {
    draw({ signals: demoDashboardData.signals.map((signal) => ({ ...signal, sample: true })), solo: true, mode: 'demo', readAt: null, lines: Promise.resolve({}) });
    expect(document.querySelector('[data-lines-span]')).toBeNull();
    expect(document.querySelector('[data-line-room]')).toBeNull();
  });
});

describe('the theme and the company', () => {
  const themes = { NWRX: { slug: 'robotics-automation', name: 'Robotics and Automation', label: 'Robotics' } };
  const about = { text: 'Makes robots that move goods.', listed: "Traded in the US (source: Lyra's scan list)", source: 'Written from its annual report for the year to 31 Dec 2025', href: 'https://www.sec.gov/report' };
  const answers = (body: unknown, status = 200) => {
    const asked = vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', asked);
    return () => asked.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/company-about'));
  };

  it("marks a name's theme before its reasons, by that theme's icon, and leaves a name in none as it was", () => {
    draw({ themes });
    expect(reasonsOf('NWRX')).toEqual(['Robotics', 'Selling has eased, RSI 44', 'Volume 1.6x usual']);
    expect(rowOf('NWRX').querySelector('[data-reasons] svg.lucide-bot')).not.toBeNull();
    expect(within(rowOf('NWRX')).getByText('Theme: Robotics and Automation')).toBeTruthy();
    expect(reasonsOf('KSLX')).toEqual(['Momentum turning up']);
  });

  it('says what an opened name does, where it is listed and its theme, under the price, and asks for that name alone', async () => {
    const asked = answers({ about });
    draw({ themes });
    expect(asked()).toEqual([]);
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    const card = screen.getByRole('region', { name: 'What it does' });
    expect(within(card).getByText('Reading what it does')).toBeTruthy();
    expect(await within(card.parentElement!).findByText('Makes robots that move goods.')).toBeTruthy();
    expect(screen.getByRole('link', { name: about.source }).getAttribute('href')).toBe(about.href);
    expect(screen.getByText('Robotics and Automation').closest('a')!.getAttribute('href')).toBe('/themes/robotics-automation');
    expect(asked()).toEqual(['/api/company-about?name=NWRX']);
    const place = screen.getByRole('region', { name: 'What it does' });
    expect(screen.getByRole('region', { name: 'Price' }).compareDocumentPosition(place) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(place.compareDocumentPosition(screen.getByRole('region', { name: 'Why it scored' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no card for a name with no stored words, and says so when they could not be read', async () => {
    answers({ about: null });
    draw();
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'What it does' })).toBeNull());
    cleanup();
    window.history.replaceState(null, '', '/radar');
    answers({}, 503);
    draw();
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    expect(await screen.findByText('Data unavailable just now.')).toBeTruthy();
  });

  it('asks for no words for a made-up example', () => {
    const asked = answers({ about });
    draw({ signals: [...SIGNALS, daily('XMPL', 95, 'strong_setup', { sample: true })], solo: true });
    fireEvent.click(rowOf('XMPL').querySelector('button')!);
    expect(asked()).toEqual([]);
    expect(screen.queryByRole('region', { name: 'What it does' })).toBeNull();
  });
});

describe('the price on an opened name', () => {
  it('leads with the price and the move with its day, over a month of daily closes with three days along the foot', async () => {
    draw();
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    const card = screen.getByRole('region', { name: 'Price' });
    expect(within(card).getByText('US$84.10')).toBeTruthy();
    expect(within(card).getByText('+1.8%').className).toContain('text-positive');
    expect(within(card).getByText('Wed')).toBeTruthy();
    expect(closesRead).toHaveBeenCalledWith('NWRX', '1y');
    const chart = await within(card).findByRole('img', { name: /^NWRX daily closes over a month, from US\$133\.50 to US\$136\.50$/ });
    expect(chart).toBeTruthy();
    for (const day of ['23 Nov', '8 Dec', '23 Dec']) expect(within(card).getByText(day)).toBeTruthy();
    expect(card.querySelector('[data-price-source]')!.textContent).toBe('Daily closes: Yahoo Finance, to Wed 23 Dec');
    // The price card comes before why it scored.
    expect(card.compareDocumentPosition(screen.getByRole('region', { name: 'Why it scored' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws three months and a year from the same read', async () => {
    draw();
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    const card = screen.getByRole('region', { name: 'Price' });
    await within(card).findByRole('img', { name: /over a month/ });
    expect(within(card).getAllByRole('radio').map((choice) => choice.textContent)).toEqual(['1M', '3M', '1Y']);
    fireEvent.click(within(card).getByRole('radio', { name: '1Y' }));
    expect(within(card).getByRole('img', { name: /^NWRX daily closes over a year, from US\$100\.00 to US\$136\.50$/ })).toBeTruthy();
    // Another year is said with its year.
    expect(within(card).getByText('23 Dec 2025')).toBeTruthy();
    expect(closesRead).toHaveBeenCalledTimes(1);
  });

  it('ends the line on the last finished day, and says which', async () => {
    closesRead.mockResolvedValue({ NWRX: { ...yearOf('2026-12-24', 367), lastDayFinished: false } });
    render(<OpenedPrice signal={SIGNALS[0]!} mode="supabase" example={false} />);
    await screen.findByRole('img', { name: /^NWRX daily closes over a month/ });
    expect(document.querySelector('[data-price-source]')!.textContent).toBe('Daily closes: Yahoo Finance, to Wed 23 Dec');
  });

  it('says where a new listing\'s closes start', async () => {
    closesRead.mockResolvedValue({ NWRX: yearOf('2026-12-23', 10) });
    render(<OpenedPrice signal={SIGNALS[0]!} mode="supabase" example={false} />);
    await screen.findByRole('img', { name: /^NWRX daily closes since 14 Dec/ });
    expect(document.querySelector('[data-price-source]')!.textContent).toBe('Daily closes since 14 Dec: Yahoo Finance, to Wed 23 Dec');
  });

  it('reads the closes again when asked, draws them, and keeps focus on the card', async () => {
    closesRead.mockResolvedValueOnce(null).mockResolvedValue({ NWRX: yearOf('2026-12-23', 367) });
    render(<OpenedPrice signal={SIGNALS[0]!} mode="supabase" example={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again to read the price' }));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Price' }));
    expect(await screen.findByRole('img', { name: /^NWRX daily closes over a month/ })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Price' }));
    expect(screen.queryByText('Data unavailable')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again to read the price' })).toBeNull();
    expect(closesRead).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the read fails', null],
    ['the answer has no closes for the name', { NWRX: null }],
  ])('says the closes are unavailable when %s, and draws nothing in their place', async (_when, answer) => {
    closesRead.mockResolvedValue(answer);
    render(<OpenedPrice signal={SIGNALS[0]!} mode="supabase" example={false} />);
    expect(await screen.findByText('Data unavailable')).toBeTruthy();
    expect(screen.getByText('The daily closes could not be read just now.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Price: Yahoo Finance')).toBeTruthy();
    // The price is the row's own, so it stands.
    expect(screen.getByText('US$84.10')).toBeTruthy();
  });

  it('keeps the price credit while loading and on too few closes, without attributing a stored scan to the chart provider', async () => {
    closesRead.mockResolvedValue({ NWRX: yearOf('2026-12-23', 1) });
    render(<OpenedPrice signal={{ ...SIGNALS[0]!, scoredOn: 'hourly' }} mode="supabase" example={false} />);
    expect(document.querySelector('[data-price-reading]')).toBeTruthy();
    expect(screen.getByText("Price: Lyra's hourly scan")).toBeTruthy();
    expect(await screen.findByText('Too few closes to draw this range.')).toBeTruthy();
    expect(screen.getByText("Price: Lyra's hourly scan")).toBeTruthy();
    expect(screen.queryByText(/Yahoo Finance/)).toBeNull();
  });

  it('keeps an undated move out of the figure', () => {
    render(<OpenedPrice signal={{ ...SIGNALS[0]!, priceDay: null, lastUpdated: '' }} mode="supabase" example={false} />);
    expect(screen.getByText('Day not known')).toBeTruthy();
    expect(screen.queryByText('+1.8%')).toBeNull();
  });

  it('says a move was not read, never +0.0%', () => {
    render(<OpenedPrice signal={{ ...SIGNALS[0]!, priceChange1d: Number.NaN }} mode="supabase" example={false} />);
    expect(screen.getByText('Move not read · Price Wed')).toBeTruthy();
    expect(screen.queryByText(/0\.0%/)).toBeNull();
  });

  it('shows an example its made-up price alone and reads nothing, and shows no card for an example beside real rows', () => {
    const example = { ...SIGNALS[0]!, sample: true };
    const demo = render(<OpenedPrice signal={example} mode="demo" example />);
    expect(screen.getByText('US$84.10')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText(/Yahoo Finance|hourly scan/)).toBeNull();
    demo.unmount();
    const { container } = render(<OpenedPrice signal={example} mode="supabase" example />);
    expect(container.textContent).toBe('');
    expect(closesRead).not.toHaveBeenCalled();
  });
});

describe('on a laptop the opened name sits beside the list', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it('keeps the list, marks the open row, and a second name takes the first one\'s place in history', async () => {
    closesRead.mockResolvedValue({ NWRX: yearOf('2026-12-23', 366), KSLX: yearOf('2026-12-23', 366) });
    draw();
    await act(async () => {});
    const before = window.history.length;
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    expect(screen.getByRole('group', { name: 'Why NWRX scored 91' })).toBeTruthy();
    // The list is still there, with its heading, and the open row is marked.
    expect(screen.getByRole('heading', { level: 1, name: "Today's scan" })).toBeTruthy();
    expect(rowOf('NWRX').getAttribute('data-picked')).toBe('true');
    expect(rowOf('KSLX').getAttribute('data-picked')).toBeNull();
    expect(window.history.length).toBe(before + 1);

    fireEvent.click(rowOf('KSLX').querySelector('button')!);
    expect(screen.getByRole('group', { name: 'Why KSLX scored 77' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Why NWRX scored 91' })).toBeNull();
    expect(rowOf('KSLX').getAttribute('data-picked')).toBe('true');
    expect(new URLSearchParams(window.location.search).get('name')).toBe('KSLX');
    // One entry for the open name, however many are picked: Back lands on the list.
    expect(window.history.length).toBe(before + 1);
  });

  it('is its own view on a phone, with the list gone', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    draw();
    fireEvent.click(rowOf('NWRX').querySelector('button')!);
    expect(screen.getByRole('group', { name: 'Why NWRX scored 91' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: "Today's scan" })).toBeNull();
    expect(screen.queryByText('KSLX')).toBeNull();
  });
});
