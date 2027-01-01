// @vitest-environment jsdom
/** The practice account over time, and each position from its fill (practice-paper-bot-b-v3). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/paper-bot/PaperAccountCharts', () => ({ PaperAccountCharts: () => null }));

import type { AccountLineReply } from '@/lib/trading/account-line';
import { PaperAccountPanel } from '../PaperAccountPanel';
import type { Account } from '../paper-bot-types';
import { scaleMoney } from '../paper-money-words';

// Made-up: US$100,000 to start, 35 NVDA bought on 3 Nov, and 41 days of closes since.
const dates = Array.from({ length: 41 }, (_, day) => new Date(Date.UTC(2026, 10, 3 + day)).toISOString().slice(0, 10));
const reply: AccountLineReply = {
  line: { dates, change: dates.map((_, day) => day * 30) },
  fills: [
    { kind: 'buy', symbol: 'NVDA', currency: 'USD', day: '2026-11-03', quantity: 35, price: 176.9 },
    { kind: 'sell', symbol: 'AMD', currency: 'USD', day: '2026-11-25', quantity: 10, price: 210 },
  ],
  held: { NVDA: { dates, closes: dates.map((_, day) => 176 + day * 0.15), buys: [{ day: '2026-11-03', quantity: 35, price: 176.9 }] } },
};
const account: Account = {
  positions: [{ symbol: 'NVDA', quantity: 35, avgEntryPrice: 176.9, currentPrice: 182.4, marketValue: 6384, unrealisedPnl: 180, unrealisedPnlPct: 2.9, currency: 'USD' }],
  totalInvested: 6191.5, marketValue: 6384, unrealisedPnl: 180, unrealisedPnlPct: 2.9, openPositions: 1, fillCount: 3,
  startingEquity: 100_000, equity: 101_240, equityCurve: [], realisedPnl: 1060, closedTrades: 1, winRate: 100, avgWin: 1060, avgLoss: 0, expectancy: 1060,
  dataSource: 'persisted', currency: 'USD', priceSessions: [{ market: 'US', open: false, day: '2026-12-13' }],
};
const LINE = '/api/trading/paper-account/line';

let asked: string[] = [];
const answer = (give: () => Response | Promise<Response>) => vi.stubGlobal('fetch', vi.fn(async (input: string) => {
  asked.push(input);
  return give();
}));
const panel = (over: Partial<Account> = {}, more: Partial<Parameters<typeof PaperAccountPanel>[0]> = {}) => <PaperAccountPanel account={{ ...account, ...over }} closing={null} onClosePosition={() => {}} {...more} />;
const chart = () => screen.findByRole('img', { name: /^Your practice account/ });
const words = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ');

beforeEach(() => {
  asked = [];
  answer(() => Response.json(reply));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the account over time', () => {
  it('draws its line from the start to the worth on the page, with a mark on each buy and sale', async () => {
    const { container } = render(panel());
    expect((await chart()).getAttribute('aria-label')).toBe('Your practice account since you started, 3 Nov 2026 to 13 Dec 2026: +US$1,240.00');
    expect(words(container)).toContain('+US$1,240.00 (+1.2%) since you started');
    fireEvent.click(screen.getByRole('button', { name: 'Bought · 3 Nov 2026, 35 NVDA at US$176.90' }));
    expect(container.querySelector('[data-pin-label]')?.textContent).toBe('Bought · 3 Nov 202635 NVDA at US$176.90');
    expect(screen.getByRole('button', { name: 'Sold · 25 Nov 2026, 10 AMD at US$210.00' })).toBeTruthy();
    expect(words(screen.getByRole('list', { name: 'The lines in the chart' }))).toBe('Your account+US$1,240.00What you started withUS$100,000');
    expect(words(container)).toContain('Daily closes: Yahoo Finance.');
    expect(words(container)).toContain('Dividends are not counted.');
  });

  it('covers a week or a month from the switch, and closes an open mark', async () => {
    const { container } = render(panel());
    await chart();
    fireEvent.click(screen.getByRole('button', { name: /^Bought/ }));
    fireEvent.click(screen.getByRole('radio', { name: '1W' }));
    // 40 at the end of the line, less where it stood seven days before.
    expect((await chart()).getAttribute('aria-label')).toBe('Your practice account over the week, 6 Dec 2026 to 13 Dec 2026: +US$250.00');
    expect(container.querySelector('[data-pin-label]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Bought/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect((await chart()).getAttribute('aria-label')).toContain('over the month, 13 Nov 2026');
  });

  it('is read once, and again only after a trade', async () => {
    const { rerender } = render(panel());
    await chart();
    rerender(panel({ equity: 101_300 }));
    rerender(panel({ equity: 101_310 }));
    expect(asked).toEqual([LINE]);
    rerender(panel({ equity: 101_310, fillCount: 4 }));
    await waitFor(() => expect(asked).toEqual([LINE, LINE]));
    // The line before stays up while the next is read.
    expect(screen.getByRole('img', { name: /^Your practice account/ })).toBeTruthy();
  });

  it('asks for nothing for a visitor, a session only account, or one with no trade', () => {
    for (const over of [{ signedOut: true }, { dataSource: 'session' as never }, { openPositions: 0, closedTrades: 0, positions: [] }]) {
      render(panel(over));
      expect(screen.queryByRole('region', { name: 'Your practice account over time' })).toBeNull();
      cleanup();
    }
    expect(asked).toEqual([]);
  });

  it('says so when the prices could not be read, keeps the positions, and tries again', async () => {
    let works = false;
    answer(() => (works ? Response.json(reply) : new Response(null, { status: 503 })));
    const onReload = vi.fn();
    const { container } = render(panel({}, { onReload }));
    await screen.findByText('Prices could not be read just now.');
    expect(words(container)).toContain('So no chart is drawn. Your practice positions are safe.');
    expect(words(container.querySelector('[data-open-holding="NVDA"]'))).toContain('US$182.40');
    works = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(await chart()).toBeTruthy();
  });

  it('names the share whose prices, splits or rate were not read', async () => {
    for (const [why, says] of [
      ['prices', 'The daily prices of AMD could not be read just now.'],
      ['splits', 'The share splits of AMD could not be read just now.'],
      ['rates', 'Lyra has no exchange rate for AMD just now.'],
    ] as const) {
      answer(() => Response.json({ line: null, why, names: ['AMD'], fills: [], held: reply.held }));
      const { container } = render(panel());
      expect(await screen.findByText(says)).toBeTruthy();
      // The other share keeps its own line.
      await waitFor(() => expect(container.querySelector('[data-open-holding="NVDA"] svg')).toBeTruthy());
      cleanup();
    }
  });

  it('says a new account has no line yet, and draws none for a total Lyra cannot add up', async () => {
    answer(() => Response.json({ line: null, why: 'new', names: [], fills: [], held: {} }));
    const { container } = render(panel());
    expect(await screen.findByText('Your line starts once there are two days of prices.')).toBeTruthy();
    expect(words(container)).not.toContain('could not be read');
    cleanup();
    answer(() => Response.json(reply));
    render(panel({ notCounted: ['NVDA'] }));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(screen.queryByRole('region', { name: 'Your practice account over time' })).toBeNull();
  });
});

describe('the open positions', () => {
  it('draws each from its fill, and opens it with the day it was filled', async () => {
    const { container } = render(panel());
    await waitFor(() => expect(container.querySelector('[data-open-holding="NVDA"] svg')).toBeTruthy());
    const list = screen.getByRole('region', { name: 'Open positions' });
    expect(words(list)).toContain('Since each fill, before dividends and fees. The dashed line is your fill price.');
    expect(words(within(list).getByRole('button', { name: /^NVDA/ }))).toContain('+3.1%');
    fireEvent.click(within(list).getByRole('button', { name: /^NVDA/ }));
    const sheet = words(screen.getByRole('dialog', { name: 'NVDA' }));
    expect(sheet).toContain('35 shares, worth US$6,384');
    expect(sheet).toContain('Bought at US$176.90, filled 3 Nov');
    expect(sheet).toContain('+US$180.00 unrealised, +2.9% after fees');
  });

  it('keeps the room for each line, and for the keys under the account, while they are read', async () => {
    let give = (_: Response) => {};
    answer(() => new Promise<Response>((done) => { give = done; }));
    const { container } = render(panel());
    const tile = () => container.querySelector('[data-open-holding="NVDA"]')!;
    expect(tile().querySelectorAll('[data-skeleton]')).toHaveLength(2);
    expect(tile().querySelector('svg')).toBeNull();
    // Its price and its change are there already, and the line that names the dashes takes its room.
    expect(words(tile())).toContain('+3.1%');
    expect(words(screen.getByRole('region', { name: 'Open positions' }))).toContain('The dashed line is your fill price.');
    // The outline is laid out with the keys' own words, which nobody is read.
    expect(words(container.querySelector('[data-keys-outline]'))).toContain('What you started withUS$100,000Daily closes: Yahoo Finance. Dividends are not counted.');
    expect(screen.queryByRole('list', { name: 'The lines in the chart' })).toBeNull();
    give(Response.json(reply));
    await chart();
    expect(container.querySelector('[data-skeleton], [data-keys-outline]')).toBeNull();
    expect(tile().querySelector('svg')).toBeTruthy();
  });

  it('keeps no room for a line that could not be read', async () => {
    answer(() => new Response(null, { status: 503 }));
    const { container } = render(panel());
    await screen.findByText('Prices could not be read just now.');
    expect(container.querySelector('[data-open-holding="NVDA"] [data-skeleton]')).toBeNull();
  });

  it('lists each buy when there was more than one', async () => {
    const twice: AccountLineReply = { ...reply, held: { NVDA: { ...reply.held.NVDA!, buys: [{ day: '2026-11-03', quantity: 20, price: 175 }, { day: '2026-11-10', quantity: 15, price: 179.43 }] } } };
    answer(() => Response.json(twice));
    const { container } = render(panel());
    await waitFor(() => expect(container.querySelector('[data-open-holding="NVDA"] svg')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /^NVDA/ }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText('Bought at US$176.90 on average')).toBeTruthy();
    expect(within(sheet.getByRole('list', { name: 'Each buy' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['20 at US$175.00, filled 3 Nov', '15 at US$179.43, filled 10 Nov']);
  });

  it('are rows, with no price and no picture, when none has a price', async () => {
    render(panel({ positions: [{ ...account.positions[0]!, priceMissing: true }] }));
    expect(await screen.findByText('Prices could not be read just now.')).toBeTruthy();
    const row = screen.getByRole('button', { name: /^NVDA/ });
    expect(words(row)).toContain('35 at US$176.90');
    expect(words(row)).toContain('No price yet');
    expect(document.querySelector('[data-open-holding]')).toBeNull();
  });
});

describe('the figures beside the line', () => {
  const all = (start: number, marks: number[]) => marks.map(scaleMoney(start, marks, 'USD'));
  it('are what the account is worth where that is short, and the change where it is not', () => {
    expect(all(100_000, [2000, 1000, 0, -1000])).toEqual(['US$102k', 'US$101k', 'US$100k', 'US$99k']);
    expect(all(5000, [20, 0, -20])).toEqual(['US$5,020', 'US$5,000', 'US$4,980']);
    expect(all(87_350, [500, 0, -500])).toEqual(['+US$500', 'US$0', '-US$500']);
    expect(all(100_000, [2500, 0])).toEqual(['+US$2.5k', 'US$0']);
    expect([1500, -250].map(scaleMoney(100_000, [1500, -250]))).toEqual(['+$1.5k', '-$250']);
  });
});
