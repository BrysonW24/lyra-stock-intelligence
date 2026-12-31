// @vitest-environment jsdom
/** Selling what the practice account holds, on the screen: the ticket, each kind of sale and the sale's own screen, against the answers the server gives (practice-orders.test.ts checks those). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@/components/Insight', () => ({ Insight: () => null }));
vi.mock('@/components/paper-bot/PaperAccountCharts', () => ({ PaperAccountCharts: () => null }));

import { PaperBotView } from '@/components/paper-bot/PaperBotView';
import type { PracticeSaleView } from '@/lib/trading/practice-orders';
import type { PracticeSaleOffer } from '@/lib/trading/practice-sales';
import type { FinishedLine, WaitingLine } from '@/lib/trading/waiting-orders';

// Made-up: six shares bought at US$150 each, last priced at US$150.
const OFFER: PracticeSaleOffer = {
  ok: true, symbol: 'NWR', company: 'Northwind Robotics', price: 150, currency: 'USD', from: { sessions: [{ market: 'US', open: false, day: '2026-12-08' }] }, oldDay: null, shares: 6, paid: 150,
  now: { price: 149.85, bringsIn: 896.1, currencyCost: false }, account: 'USD', waiting: null, firstDay: '2026-12-09', endsOn: '2027-03-08',
  line: [{ day: '2026-09-10', close: 144 }, { day: '2026-11-02', close: 153 }, { day: '2026-12-08', close: 150 }],
  fall: { percent: 8.2, from: { day: '2026-08-18', price: 160 }, to: { day: '2026-08-19', price: 146.9 }, since: null },
};
const bar = (day: string, open: number, high: number, low: number, close: number) => ({ day, range: { open, high, low }, close });
const BARS = [bar('2026-12-08', 149, 152, 147, 150), bar('2026-12-09', 148, 151, 144, 147)];
const GAP = bar('2026-12-10', 126, 130, 124, 128.2);
const SALE: PracticeSaleView = {
  id: 'sale-1', symbol: 'NWR', currency: 'USD', quantity: 6, sells: 'stop', stop: 140, limit: null, held: 6, paid: 150, split: false, placedOn: '2026-12-08', firstDay: '2026-12-09', endsOn: '2027-03-08', today: '2026-12-10',
  bars: BARS, outcome: { state: 'waiting', stopReachedOn: null },
};
const WAITING: WaitingLine = { id: 'sale-1', symbol: 'NWR', quantity: 6, sells: 'stop', stop: 140, limit: null, currency: 'USD', setAside: 0, endsOn: '2027-03-08' };
const nwr = { symbol: 'NWR', quantity: 6, avgEntryPrice: 150, currentPrice: 150, marketValue: 900, unrealisedPnl: -3, unrealisedPnlPct: -0.3, currency: 'USD' };
const ACCOUNT = {
  positions: [nwr], totalInvested: 900, marketValue: 900, unrealisedPnl: -3, unrealisedPnlPct: -0.3, openPositions: 1, fillCount: 1, startingEquity: 10_000, equity: 9_997,
  equityCurve: [], realisedPnl: 0, closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD',
};

type Reply = { status?: number; body: unknown } | 'lost';
type Action = 'sell_offer' | 'sell_now' | 'sell' | 'view' | 'cancel';
let replies: Partial<Record<Action, Reply[]>>;
let sent: Array<Record<string, unknown> & { action: string }>;
let account: Record<string, unknown>;
beforeEach(() => {
  localStorage.clear();
  replies = { sell_offer: [{ body: OFFER }] };
  sent = [];
  account = ACCOUNT;
  vi.stubGlobal('fetch', vi.fn(async (address: string, init?: { body?: string }) => {
    if (address === '/api/trading/paper-account') return Response.json(account);
    if (address === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
    if (address !== '/api/trading/practice-orders') return new Response(null, { status: 404 });
    const body = JSON.parse(init!.body!) as (typeof sent)[number];
    sent.push(body);
    const all = replies[body.action as Action] ?? [];
    const next = all.length > 1 ? all.shift() : all[0];
    if (!next || next === 'lost') throw new TypeError('Failed to fetch');
    return { status: next.status ?? 200, json: async () => next.body };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const said = () => document.body.textContent!.replace(/\s+/g, ' ');
const selling = async () => {
  render(<PaperBotView />);
  await waitFor(() => expect(said()).toContain('US$9,997.00'));
  fireEvent.click(button('Propose a practice trade')!);
  fireEvent.click(screen.getByRole('radio', { name: 'Selling' }));
};
const kind = async (name: RegExp) => {
  await selling();
  await screen.findByText('How should it sell?');
  fireEvent.click(button(name)!);
};
const type = (label: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
/** The practice account with this sale in it, opened on its own screen. */
const opened = async (sale: PracticeSaleView, title: string, over: { waiting?: WaitingLine[]; finished?: FinishedLine[] } = { waiting: [WAITING] }) => {
  account = { ...ACCOUNT, positions: [], openPositions: 0, ...over };
  replies.view = [{ body: { ok: true, order: sale } }];
  render(<PaperBotView />);
  fireEvent.click(await screen.findByRole('button', { name: /^NWR/ }));
  await screen.findByRole('heading', { level: 1, name: title });
};

describe('the selling side of the ticket', () => {
  it('goes to the one share held, and offers four ways to sell it', async () => {
    await selling();
    expect(await screen.findByText('How should it sell?')).toBeTruthy();
    expect(screen.getByText('6 shares held')).toBeTruthy();
    for (const line of ['Sells now, at the latest price.', 'Waits, then sells at your price or more.', 'Sells after a fall to your stop.', 'It can sell lower.', 'A stop that never sells below your limit.', 'It may not sell.']) expect(screen.getByText(line)).toBeTruthy();
    expect(sent).toEqual([{ action: 'sell_offer', symbol: 'NWR' }]);
  });

  it('asks which shares when more than one is held', async () => {
    account = { ...ACCOUNT, openPositions: 2, positions: [nwr, { ...nwr, symbol: 'HLG', quantity: 1 }] };
    await selling();
    expect(screen.getByText('Which shares?')).toBeTruthy();
    expect(screen.getByText('1 share held')).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.click(button(/^NWR/)!);
    expect(await screen.findByText('How should it sell?')).toBeTruthy();
    fireEvent.click(button('Change company')!);
    expect(screen.getByText('Which shares?')).toBeTruthy();
  });

  it('says there is nothing to sell, with the way to buy', async () => {
    account = { ...ACCOUNT, positions: [], openPositions: 0, equity: 9_997 };
    render(<PaperBotView />);
    await screen.findByText('No pretend trades yet');
    fireEvent.click(button('Propose a practice trade')!);
    fireEvent.click(screen.getByRole('radio', { name: 'Selling' }));
    expect(screen.getByText('No pretend shares to sell yet')).toBeTruthy();
    fireEvent.click(button('Buy with pretend money')!);
    expect(screen.getByRole('textbox', { name: 'Which company?' })).toBeTruthy();
  });

  it('leaves only a sale now for shares an order waits on, and opens that order', async () => {
    replies.sell_offer = [{ body: { ...OFFER, waiting: { id: 'sale-1', sells: 'stop' } } }];
    replies.view = [{ body: { ok: true, order: SALE } }];
    await selling();
    expect(await screen.findByText('A pretend order already waits on these shares.')).toBeTruthy();
    expect(button(/^Market/)).toBeTruthy();
    expect(button(/^(Limit|Stop)/)).toBeNull();
    fireEvent.click(button('See that order')!);
    expect(await screen.findByRole('heading', { level: 1, name: 'NWR stop' })).toBeTruthy();
  });

  it('lets nothing wait on an old price, and says its day', async () => {
    replies.sell_offer = [{ body: { ...OFFER, oldDay: '2026-10-26' } }];
    await selling();
    await waitFor(() => expect(said()).toContain('The latest price Lyra has is from 26 Oct.'));
    expect(button(/^(Limit|Stop)/)).toBeNull();
  });
});

describe('a sale now', () => {
  it('says what it brings in, then what it made', async () => {
    replies.sell_now = [{ body: { ok: true, symbol: 'NWR', shares: 6, price: 149.85, currency: 'USD', made: -6.9 } }];
    await kind(/^Market/);
    for (const words of ['Sells 6 shares', 'Less the fee', 'US$896.10', '-US$0.90']) expect(screen.getByText(words)).toBeTruthy();
    fireEvent.click(button('Close 6 shares with pretend money')!);
    await waitFor(() => expect(said()).toContain('6 NWR sold with pretend money.'));
    expect(said()).toContain('-US$6.90 on this trade, with every fee in it.');
    expect(sent.at(-1)).toEqual({ action: 'sell_now', symbol: 'NWR', shares: 6, price: 150 });
    expect(button(/^Close/)).toBeNull();
  });

  it('lets a keyboard reader sell fewer shares and rejects zero or too many', async () => {
    replies.sell_now = [{ body: { ok: true, symbol: 'NWR', shares: 2, price: 149.85, currency: 'USD', made: -2.3 } }];
    await kind(/^Market/);
    const quantity = screen.getByRole('textbox', { name: 'Shares to sell' });
    fireEvent.change(quantity, { target: { value: '0' } });
    expect(button(/^Sell|^Close/)?.hasAttribute('disabled')).toBe(true);
    fireEvent.change(quantity, { target: { value: '7' } });
    expect(button(/^Sell|^Close/)?.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Sells')).toBeTruthy();
    fireEvent.change(quantity, { target: { value: '' } });
    expect(screen.getByText('Sells')).toBeTruthy();
    fireEvent.change(quantity, { target: { value: '2' } });
    expect(screen.getByText('4 shares would remain.')).toBeTruthy();
    expect(screen.getByText('Not known')).toBeTruthy();
    expect(screen.queryByText('Against what you paid')).toBeNull();
    fireEvent.click(button('Sell 2 shares with pretend money')!);
    await waitFor(() => expect(said()).toContain('2 NWR sold with pretend money.'));
    expect(sent.at(-1)).toEqual({ action: 'sell_now', symbol: 'NWR', shares: 6, quantity: 2, selectionId: expect.stringMatching(/^[0-9a-f-]{36}$/i), price: 150 });
  });

  it('does not offer a second partial sale after an ambiguous lost answer', async () => {
    replies.sell_now = ['lost'];
    await kind(/^Market/);
    type('Shares to sell', '2');
    fireEvent.click(button('Sell 2 shares with pretend money')!);
    await waitFor(() => expect(said()).toContain('Check your practice account before you try again.'));
    expect((screen.getByRole('textbox', { name: 'Shares to sell' }) as HTMLInputElement).value).toBe('2');
    expect(button(/^Sell 2 shares/)).toBeNull();
    expect(button('Back to your practice account')).toBeTruthy();
    expect(sent.filter(({ action }) => action === 'sell_now')).toHaveLength(1);
    expect(sent.at(-1)).toMatchObject({ shares: 6, quantity: 2, selectionId: expect.any(String) });
  });

  it('keeps a partial draft after a definitive refusal, allowing only an explicit retry', async () => {
    replies.sell_now = [{ body: { ok: false, reason: 'Nothing was sold yet.', lines: ['The sale was refused.'] } }];
    await kind(/^Market/);
    type('Shares to sell', '2');
    fireEvent.click(button('Sell 2 shares with pretend money')!);
    await waitFor(() => expect(said()).toContain('The sale was refused.'));
    expect((screen.getByRole('textbox', { name: 'Shares to sell' }) as HTMLInputElement).value).toBe('2');
    expect(button('Sell 2 shares with pretend money')).toBeTruthy();
    expect(sent.filter(({ action }) => action === 'sell_now')).toHaveLength(1);
  });

  it('does not offer a second sale when no answer came', async () => {
    replies.sell_now = ['lost'];
    await kind(/^Market/);
    fireEvent.click(button('Close 6 shares with pretend money')!);
    await waitFor(() => expect(said()).toContain('Check your practice account before you try again.'));
    expect(button(/^Close/)).toBeNull();
    expect(button('Back to your practice account')).toBeTruthy();
  });

  it("shows today's figures when they have moved, and sells nothing by itself", async () => {
    replies.sell_offer = [{ body: OFFER }, { body: { ...OFFER, price: 148, now: { ...OFFER.now, price: 147.85, bringsIn: 884.1 } } }];
    replies.sell_now = [{ body: { ok: false, checkAgain: true, reason: 'Nothing was sold yet.', lines: ['The price or your shares have changed since you opened this.', "Today's figures are here now."] } }];
    await kind(/^Market/);
    fireEvent.click(button('Close 6 shares with pretend money')!);
    expect(await screen.findByText('US$884.10')).toBeTruthy();
    expect(said()).toContain('Nothing was sold yet.');
    expect(sent.filter(({ action }) => action === 'sell_now')).toHaveLength(1);
  });
});

describe('a sale that waits', () => {
  it('is a stop: every share, what it would lose, what it cannot stop, and that it ends', async () => {
    replies.sell = [{ body: { ok: true, id: 'x' } }];
    replies.view = [{ body: { ok: true, order: SALE } }];
    await kind(/^Stop(?!-)/);
    expect(document.querySelector('[data-shares]')!.textContent).toBe('Shares6');
    expect(button('Enter your stop first')).toHaveProperty('disabled', true);
    type('Your stop (US$)', '140');
    // 140 less the usual 0.1% is 139.86, against 150 paid, for six shares.
    expect(screen.getByText('-US$60.84')).toBeTruthy();
    expect(screen.getByText('Its biggest overnight fall in a year was 8%.')).toBeTruthy();
    expect(screen.getByText('US$160.00 to US$146.90, 18 to 19 August (Yahoo Finance).')).toBeTruthy();
    expect(screen.getByText('A stop ends too.')).toBeTruthy();
    expect(screen.getByText('After Mon 8 Mar, nothing sells for you.')).toBeTruthy();
    expect([...document.querySelectorAll('[data-your-price]')].map((line) => line.getAttribute('data-your-price'))).toEqual(['You paid', 'Your stop']);
    fireEvent.click(button('Set the pretend stop')!);
    expect(await screen.findByText('Still waiting')).toBeTruthy();
    expect(sent.find(({ action }) => action === 'sell')).toEqual({ action: 'sell', id: expect.any(String), symbol: 'NWR', sells: 'stop', stop: 140 });
  });

  it.each([['150', 'This is the price now, and a stop goes below it.'], ['160', 'This is above the price, and a stop goes below it.'], ['abc', 'Enter a price.']])('does not set a stop at %s, and says why', async (typed, why) => {
    await kind(/^Stop(?!-)/);
    type('Your stop (US$)', typed);
    expect(screen.getByText(why)).toBeTruthy();
    expect(button('Fix your stop first')).toHaveProperty('disabled', true);
  });

  it('is a stop with a limit, which may keep the shares and grow the loss', async () => {
    await kind(/^Stop-limit/);
    type('Your stop (US$)', '140');
    expect(button('Enter your limit first')).toHaveProperty('disabled', true);
    type('Your limit (US$)', '141');
    expect(screen.getByText('Your limit goes at your stop or below it.')).toBeTruthy();
    type('Your limit (US$)', '135');
    expect(screen.getByText('After US$140 is reached, it sells at US$135 or more.')).toBeTruthy();
    expect(screen.getByText('If the price jumps past both, you keep the shares and the loss can grow.')).toBeTruthy();
    expect(document.querySelector('[data-between]')).toBeTruthy();
    expect(button('Place the pretend order')).toHaveProperty('disabled', false);
  });

  it('is a limit over the price, and says what it would make', async () => {
    await kind(/^Limit/);
    type('Least you will take for a share (US$)', '149');
    expect(screen.getByText('This is below the price, so pick Market instead.')).toBeTruthy();
    type('Least you will take for a share (US$)', '160');
    expect(screen.getByText('+US$60.00')).toBeTruthy();
    expect(screen.getByText('If it has not sold by Mon 8 Mar, the order ends and you keep the shares.')).toBeTruthy();
  });

  it('sends the same order again after a lost answer, and lets nothing about it change', async () => {
    replies.sell = ['lost', { body: { ok: true, id: 'x' } }];
    replies.view = [{ body: { ok: true, order: SALE } }];
    await kind(/^Stop(?!-)/);
    type('Your stop (US$)', '140');
    fireEvent.click(button('Set the pretend stop')!);
    await waitFor(() => expect(said()).toContain('Press it again: the order is never placed twice.'));
    expect((screen.getByRole('textbox', { name: 'Your stop (US$)' }).closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    fireEvent.click(button('Place the same order again')!);
    await screen.findByText('Still waiting');
    const [first, second] = sent.filter(({ action }) => action === 'sell');
    expect(second).toEqual(first);
  });
});

describe('sales on the practice account', () => {
  const listed = async (over: object) => {
    account = { ...ACCOUNT, positions: [], openPositions: 0, ...over };
    render(<PaperBotView />);
    return within(await screen.findByRole('button', { name: /^NWR/ }));
  };
  it.each<[Partial<WaitingLine>, string]>([
    [{}, 'Stop US$140: sell 6'],
    [{ sells: 'limit', stop: undefined, limit: 160 }, 'Limit US$160: sell 6'],
    [{ notChecked: true }, 'Stop US$140: not checked'],
  ])('lists one that waits as %o', async (over, words) => {
    expect((await listed({ waiting: [{ ...WAITING, ...over }] })).getByText(words)).toBeTruthy();
  });

  it('gives a day for one that is checked, and none for one that is not', async () => {
    expect((await listed({ waiting: [WAITING] })).getByText('Ends 8 Mar')).toBeTruthy();
    cleanup();
    expect((await listed({ waiting: [{ ...WAITING, notChecked: true }] })).queryByText(/^Ends/)).toBeNull();
  });

  it('prints a line that warns in bold ink, and every other one quietly', async () => {
    const look = (node: HTMLElement) => node.className.split(' ');
    expect(look((await listed({ waiting: [{ ...WAITING, notChecked: true }] })).getByText('Stop US$140: not checked'))).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']));
    cleanup();
    expect(look((await listed({ waiting: [WAITING] })).getByText('Stop US$140: sell 6'))).toContain('text-ink-3');
    cleanup();
    const ended = { id: 'sale-1', symbol: 'NWR', end: 'ended', on: '2027-03-08', sells: 'stop' } as const;
    expect(look((await listed({ finished: [{ ...ended, stays: true }] })).getByText('Stop ended 8 Mar: nothing sells now'))).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']));
  });

  it('keeps a stop that ended in the list after it was opened, while the shares are held', async () => {
    const finished: FinishedLine[] = [{ id: 'sale-1', symbol: 'NWR', end: 'ended', on: '2027-03-08', sells: 'stop', stays: true }];
    await opened({ ...SALE, today: '2027-03-09', outcome: { state: 'ended', highs: [], unreadDay: null } }, 'NWR stop', { finished });
    fireEvent.click(button('See your practice account')!);
    expect(await screen.findByText('Stop ended 8 Mar: nothing sells now')).toBeTruthy();
  });
});

describe("a sale's own screen", () => {
  it('says how far the last close is from the stop, and what it does', async () => {
    await opened(SALE, 'NWR stop');
    for (const words of ['Sells 6 after a fall to US$140.00', 'US$147.00', 'US$7.00 above your stop']) expect(screen.getByText(words)).toBeTruthy();
    expect(document.querySelector('[data-your-price="Your stop"]')).toBeTruthy();
  });

  it('says the day opened past the stop, with the gap and what it lost', async () => {
    await opened({ ...SALE, held: 0, paid: null, bars: [...BARS, GAP], outcome: { state: 'filled', on: '2026-12-10', price: 125.87, made: -144.78, day: GAP.range } }, 'NWR stop');
    for (const words of ['Sold Thu 10 Dec', 'US$125.87', '-US$144.78 price change before fees', 'US$14.13 a share below your stop.', 'It opened at US$126.00, past your stop.']) expect(screen.getByText(words)).toBeTruthy();
    expect(document.querySelector('[data-gap]')!.textContent).toBe('Gap');
    expect(document.querySelector('[data-bought="Sold"]')).toBeTruthy();
    expect(button(/cancel/i)).toBeNull();
  });

  it('says a stop-limit sold nothing when the price jumped past both, and what it waits for', async () => {
    await opened({ ...SALE, sells: 'stop_limit', limit: 135, bars: [...BARS, GAP], outcome: { state: 'waiting', stopReachedOn: '2026-12-10' } }, 'NWR stop-limit');
    for (const words of ['Not sold Thu 10 Dec', 'US$128.20', '-US$130.80 if sold at this price', 'You still hold 6 shares.', 'The price jumped past both.', 'It now waits for US$135.00 or more.']) expect(screen.getByText(words)).toBeTruthy();
    expect(button('Cancel the pretend order')).toBeTruthy();
  });

  it('leaves room over the chart for the name of a stop that is on its top line', async () => {
    const week = [bar('2026-12-14', 128, 130, 127, 129), bar('2026-12-15', 129, 131, 128, 128.5), bar('2026-12-16', 128.5, 130, 126, 127), bar('2026-12-17', 127, 131.5, 126.5, 131), bar('2026-12-18', 131, 132, 129, 130)];
    await opened({ ...SALE, sells: 'stop_limit', limit: 135, today: '2026-12-18', bars: week, outcome: { state: 'waiting', stopReachedOn: '2026-12-10' } }, 'NWR stop-limit');
    expect(parseFloat(document.querySelector<HTMLElement>('[data-your-price="Your stop"]')!.style.top)).toBe(0);
    expect(document.querySelector('[data-name-room]')!.className).toContain('pt-[22px]');
    cleanup();
    await opened(SALE, 'NWR stop');
    expect(document.querySelector('[data-name-room]')).toBeNull();
  });

  it('says first that nothing sells now once a stop has ended, and sets a new one without placing it', async () => {
    await opened({ ...SALE, today: '2027-03-09', outcome: { state: 'ended', highs: [], unreadDay: null } }, 'NWR stop');
    expect(said()).toContain('Nothing sells for you now.');
    expect(said()).toContain('Your stop ended Mon 8 Mar.');
    fireEvent.click(button('Set a new pretend stop')!);
    expect(await screen.findByDisplayValue('140.00')).toBeTruthy();
    expect(sent.some(({ action }) => action === 'sell')).toBe(false);
  });

  it('says how close a limit came when it ended', async () => {
    await opened({ ...SALE, sells: 'limit', stop: null, limit: 160, today: '2027-03-09', outcome: { state: 'ended', unreadDay: null, highs: [{ day: '2026-12-09', high: 151 }, { day: '2027-02-03', high: 158.4 }, { day: '2027-03-08', high: 153 }] } }, 'NWR limit order');
    expect(screen.getByText('It came within US$1.60.')).toBeTruthy();
    expect(screen.getByText('The highest was US$158.40, on Wed 3 Feb.')).toBeTruthy();
  });

  it('says it is not being checked and why, and can still be cancelled', async () => {
    replies.cancel = [{ body: { ok: true, order: { ...SALE, outcome: { state: 'cancelled' } } } }];
    await opened({ ...SALE, outcome: { state: 'not_checked', what: { day: '2026-12-10' } } }, 'NWR stop');
    expect(said()).toContain('Your stop is not being checked.');
    expect(said()).toContain('No prices for Thu 10 Dec.');
    fireEvent.click(button('Cancel the pretend order')!);
    expect(await screen.findByText('Nothing sold')).toBeTruthy();
    expect(screen.getByText('You still hold 6 shares.')).toBeTruthy();
  });
});
