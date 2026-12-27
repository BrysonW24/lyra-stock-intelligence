// @vitest-environment jsdom
/**
 * The Trade log as trades-log-v3.html draws it: the reader's trades marked on their own line, a small line and one
 * figure for each share bought, a trade that did not save, and the page while it is read. Made-up figures.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradesLoading from '@/app/trades/loading';
import { TradeLogView } from '@/components/trades/TradeLogView';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';
import type { DashboardData, PortfolioHolding } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const hoisted = vi.hoisted(() => ({
  closes: vi.fn<(key: string, range: string) => Promise<unknown>>(),
  book: { account: false, holdings: [] as unknown[], base: 'USD', waiting: false },
}));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: hoisted.closes }));
vi.mock('@/components/portfolio/use-index-or-stocks', () => ({ useOwnBook: () => hoisted.book }));

// 35 weekdays, 2 Nov to 18 Dec 2026. A share that starts at 100 and gains 1 a day ends on 134.
const DAYS = Array.from({ length: 47 }, (_, place) => new Date(Date.UTC(2026, 10, 2) + place * 86_400_000))
  .filter((day) => ![0, 6].includes(day.getUTCDay()))
  .map((day) => day.toISOString().slice(0, 10));
const RISING: ClosesBySymbol = { NVDA: { dates: DAYS, closes: DAYS.map((_, place) => 100 + place), lastDayFinished: true } };
const NVDA = { symbol: 'NVDA', quantity: 20, averagePrice: 100, currentPrice: 134, marketValue: 2680, currency: 'USD', purchaseDate: '2026-11-02' } as PortfolioHolding;
const DATA = { signals: [], portfolio: [], mode: 'demo' } as unknown as DashboardData;

const log = (id: number, symbol: string, shares: number, price: number, day: string | undefined, extra: object = {}) => ({
  id: `local-${id}`, symbol, side: shares > 0 ? 'buy' : 'sell', notional_value: Math.abs(shares * price), quantity_delta: shares, fill_price: price, cash_delta: -shares * price,
  status: 'applied', source: 'form', created_at: `2026-12-0${id}T03:00:00Z`, undone_at: null, currency: 'USD', ...(day ? { traded_on: day } : {}), ...extra,
});
const BOUGHT = log(1, 'NVDA', 20, 131.8, '2026-11-09');
const UNDONE = log(2, 'MSFT', 10, 400, '2026-11-23', { status: 'undone', undone_at: '2026-12-02T04:00:00Z' });
const SOLD = log(3, 'TXN', -5, 182, '2026-12-03');

const show = (logs: object[], data: DashboardData | undefined = DATA) => {
  window.localStorage.setItem('lyra.trades.logs', JSON.stringify(logs));
  return render(<TradeLogView solo data={data} names={{ NVDA: 'NVIDIA · Semiconductors' }} />);
};
const card = () => screen.getByRole('region', { name: 'Your trades' });
const row = (id: number) => document.querySelector<HTMLElement>(`[data-trade="local-${id}"]`)!;

beforeEach(() => {
  installMemoryStorage();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T01:00:00Z') });
  hoisted.closes.mockReset().mockResolvedValue(RISING);
  hoisted.book.holdings = [NVDA];
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, reasons: [] }))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the first card', () => {
  it('counts the trades and marks each on its day of your own line, the undone one left off', async () => {
    show([SOLD, UNDONE, BOUGHT]);
    expect(await within(card()).findByText('2 on your line · 1 undone')).toBeTruthy();
    expect(card().textContent).toContain('3 logged');
    expect(within(card()).getByRole('img', { name: 'Your portfolio over the time you have held it, +34.0%' })).toBeTruthy();
    const marks = within(card()).getAllByRole('button', { name: /^(Bought|Sold) · / });
    expect(marks.map((mark) => mark.getAttribute('aria-label'))).toEqual(['Bought · 9 Nov 2026, 20 NVDA at US$131.80', 'Sold · 3 Dec 2026, 5 TXN at US$182.00']);
    fireEvent.click(marks[0]!);
    expect(marks[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(card().textContent).toContain('a sale is marked but does not move it.');
    expect(card().textContent).toContain('Daily closes: Yahoo Finance.');
  });

  it('follows the period: a trade before it is not on the line', async () => {
    show([SOLD, UNDONE, BOUGHT]);
    await within(card()).findByText('2 on your line · 1 undone');
    fireEvent.click(within(card()).getByRole('radio', { name: '1M' }));
    expect(within(card()).getByText('1 on your line · 1 undone')).toBeTruthy();
    expect(within(card()).getByRole('img', { name: 'Your portfolio over the month, +19.6%' })).toBeTruthy();
  });

  it('draws no line and no periods where the prices were not read, and says so', async () => {
    hoisted.closes.mockResolvedValue(null);
    show([BOUGHT]);
    expect(await within(card()).findByText('No line is drawn: the daily prices of your holdings could not be read.')).toBeTruthy();
    expect(within(card()).queryByRole('radiogroup')).toBeNull();
    expect(card().textContent).toContain('1 logged');
    expect(row(1).querySelector('[data-since]')).toBeNull();
    expect(document.body.textContent).not.toContain('Lines run from the trade');
    expect(document.querySelector('summary')!.textContent).not.toContain('Yahoo Finance');
  });

  it('keeps to its figure where the page itself could not be read', () => {
    show([BOUGHT], { ...DATA, unavailable: true } as unknown as DashboardData);
    expect(card().textContent).toBe('Your trades1 logged');
  });
});

describe('each trade', () => {
  it('shows what a bought share has done since, from the close on the day to the latest', async () => {
    show([SOLD, UNDONE, BOUGHT]);
    await waitFor(() => expect(row(1).querySelector('[data-since]')?.textContent).toBe('Since +27.6%'));
    expect(row(1).querySelector('[data-line="up"]')).toBeTruthy();
    expect(row(1).textContent).toContain('Bought 20 at US$131.80, Mon 9 Nov');
    expect(row(1).textContent).toContain('-US$2,636');
    // Only the bought share's closes are asked for, for as long as a trade is likely to have been held.
    expect(hoisted.closes.mock.calls.every(([key, range]) => key === 'NVDA' && range === '5y')).toBe(true);
    expect(document.body.textContent).toContain('Lines run from the trade to the latest close');
    expect(document.querySelector('summary')!.textContent).toContain('Daily closes: Yahoo Finance, to Fri 18 Dec.');
  });

  it('names the last close a line runs to, and both where two shares end on different days', async () => {
    const bhp = log(4, 'BHP.AX', 10, 45, '2026-11-09');
    // New York's Friday has not closed, so its line ends on Thursday. Sydney's has.
    hoisted.closes.mockResolvedValue({ NVDA: { ...RISING.NVDA!, lastDayFinished: false } });
    const { unmount } = show([BOUGHT]);
    await waitFor(() => expect(document.querySelector('summary')!.textContent).toContain('Daily closes: Yahoo Finance, to Thu 17 Dec.'));
    unmount();
    hoisted.closes.mockResolvedValue({ NVDA: { ...RISING.NVDA!, lastDayFinished: false }, 'BHP.AX': RISING.NVDA! });
    show([BOUGHT, bhp]);
    await waitFor(() => expect(document.querySelector('summary')!.textContent).toContain('Daily closes: Yahoo Finance, ending Thu 17 Dec to Fri 18 Dec.'));
  });

  it('does not say what a share did after it was sold, or was undone', async () => {
    hoisted.closes.mockResolvedValue({ ...RISING, TXN: RISING.NVDA, MSFT: RISING.NVDA });
    show([SOLD, UNDONE, BOUGHT]);
    await waitFor(() => expect(row(1).querySelector('[data-since]')).toBeTruthy());
    for (const id of [2, 3]) {
      expect(row(id).querySelector('[data-since]')).toBeNull();
      expect(row(id).querySelector('[data-line-room]')).toBeNull();
    }
    expect(row(2).textContent).toContain('Undone');
    expect(within(row(2)).queryByRole('button')).toBeNull();
  });

  it('has no line, no room for one and no figure where no day was given', async () => {
    show([log(1, 'NVDA', 20, 131.8, undefined)]);
    expect(await within(card()).findByText('None on your line')).toBeTruthy();
    expect(card().textContent).toContain('1 trade has no day saved, so it has no mark.');
    expect(row(1).textContent).toContain('day not given');
    expect(row(1).querySelector('[data-since], [data-line-room]')).toBeNull();
  });
});

describe('a trade that did not save', () => {
  const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
  const account = () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/trades' && init?.method === 'POST') return answer({ ok: false, error: 'Too many trades in a minute.' }, 429);
      if (url === '/api/trades') return answer({ ok: true, logs: [{ ...BOUGHT, id: 'local-1' }] });
      return answer({ ok: true, reasons: [] });
    }));
    return render(<TradeLogView data={DATA} />);
  };
  const form = () => screen.getByRole('form', { name: 'Log a trade' });
  const box = (label: string) => within(form()).getByLabelText(label) as HTMLInputElement;
  const close = () => fireEvent.click(within(screen.getByRole('dialog', { name: 'Log a trade' })).getByRole('button', { name: 'Close' }));

  it('says nothing changed, keeps the figures for another try, and goes once there is nothing to try', async () => {
    account();
    await waitFor(() => expect(row(1)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Log a trade' }));
    for (const [label, value] of [['Ticker', 'NVDA'], ['Shares', '20'], ['Price per share', '131.80']] as const) fireEvent.change(box(label), { target: { value } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Log trade' }));
    expect((await within(form()).findByRole('alert')).textContent).toBe('Too many trades in a minute.');
    close();

    // A notice keeps its last two words together with a no-break space; read here as a plain one.
    const notice = () => (screen.getByRole('alert').textContent ?? '').replace(/\s+/g, ' ');
    for (const words of ['That trade did not save', 'Nothing changed.', 'Your figures are still in the form.']) expect(notice()).toContain(words);
    // The notice stands in the chart's place, over the trades, with one thing to press.
    expect(screen.queryByRole('region', { name: 'Your trades' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log a trade' })).toBeNull();
    expect(row(1)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect([box('Ticker').value, box('Shares').value, box('Price per share').value]).toEqual(['NVDA', '20', '131.80']);
    // Closed again without a save, it still did not save.
    close();
    expect(notice()).toContain('That trade did not save');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    for (const label of ['Shares', 'Price per share']) fireEvent.change(box(label), { target: { value: '' } });
    close();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(card()).toBeTruthy();
  });
});

describe('while the log is read', () => {
  it('names the page over the outlines of the card and three trades', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<TradeLogView data={DATA} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Trade log' })).toBeTruthy();
    expect(screen.getByText('Loading your trade log')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Your trades' })).toBeNull();
  });

  it('opens on the same outlines before the page itself has come', () => {
    render(<TradesLoading />);
    expect(screen.getByRole('heading', { level: 1, name: 'Trade log' })).toBeTruthy();
    expect(screen.getByText('Loading your trade log')).toBeTruthy();
  });
});
