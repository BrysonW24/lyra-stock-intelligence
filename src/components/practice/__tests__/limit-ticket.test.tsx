// @vitest-environment jsdom
/** A pretend limit order on the screen: placed, waiting, bought, ended and cancelled, against the answers the server gives (practice-orders.test.ts checks those). */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: (query: string) => (query.trim() ? [{ symbol: 'NWR', name: 'Northwind Robotics', scored: true }] : []) }));
vi.mock('@/components/Insight', () => ({ Insight: () => null }));

import { PaperBotView } from '@/components/paper-bot/PaperBotView';
import type { PracticeLimitOffer, PracticeOrderView } from '@/lib/trading/practice-orders';
import type { FinishedLine, WaitingLine } from '@/lib/trading/waiting-orders';

const OFFER: PracticeLimitOffer = {
  ok: true, symbol: 'NWR', company: 'Northwind Robotics', price: 190, currency: 'USD', move: { text: '+0.8% on Tuesday', tone: 'up' }, from: { sessions: [{ market: 'US', open: false, day: '2026-12-08' }] },
  account: 'USD', cash: 10_000, money: { perUnit: 1, changes: false }, rate: null, smallest: 500, amounts: [500, 1000, 2000], firstDay: '2026-12-09', endsOn: '2027-03-08',
  line: [{ day: '2026-09-10', close: 184 }, { day: '2026-11-02', close: 193 }, { day: '2026-12-08', close: 190 }],
};
const bar = (day: string, open: number, high: number, low: number, close: number) => ({ day, range: { open, high, low }, close });
const ORDER: PracticeOrderView = {
  id: 'order-1', symbol: 'NWR', currency: 'USD', quantity: 5, limit: 180, split: false, placedOn: '2026-12-08', firstDay: '2026-12-09', endsOn: '2027-03-08', today: '2026-12-10', setAside: { amount: 903, currency: 'USD' },
  bars: [bar('2026-12-08', 189, 191, 187, 190), bar('2026-12-09', 188, 190, 185, 186), bar('2026-12-10', 184, 186, 181.2, 185.5)], outcome: { state: 'waiting' },
};
const WAITING: WaitingLine = { id: 'order-1', symbol: 'NWR', quantity: 5, limit: 180, currency: 'USD', setAside: 903, endsOn: '2027-03-08' };
const ACCOUNT = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 10_000, equity: 10_000,
  equityCurve: [], realisedPnl: 0, closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD',
};

type Reply = { status?: number; body: unknown } | 'lost' | Promise<{ status?: number; body: unknown }>;
let replies: Partial<Record<'offer' | 'place' | 'view' | 'cancel', Reply[]>>;
let sent: Array<Record<string, unknown> & { action: string }>;
let account: Record<string, unknown>;
beforeEach(() => {
  localStorage.clear();
  replies = { offer: [{ body: OFFER }] };
  sent = [];
  account = ACCOUNT;
  vi.stubGlobal('fetch', vi.fn(async (address: string, init?: { body?: string }) => {
    if (address === '/api/trading/paper-account') return Response.json(account);
    if (address === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
    const body = JSON.parse(init!.body!) as (typeof sent)[number];
    sent.push(body);
    const all = replies[body.action as 'offer'] ?? [];
    const next = await (all.length > 1 ? all.shift() : all[0]);
    if (!next || next === 'lost') throw new TypeError('Failed to fetch');
    return { status: next.status ?? 200, json: async () => next.body };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const price = () => screen.getByRole('textbox', { name: 'Most you will pay for a share (US$)' });
const type = (value: string) => fireEvent.change(price(), { target: { value } });
const picker = async () => {
  render(<PaperBotView />);
  await screen.findByText('No pretend trades yet');
  fireEvent.click(button('Propose a practice trade')!);
  fireEvent.change(screen.getByRole('textbox', { name: 'Which company?' }), { target: { value: 'north' } });
  fireEvent.click(button(/Northwind Robotics/)!);
};
const ticket = async (typed?: string) => {
  await picker();
  fireEvent.click(button(/^Limit/)!);
  await screen.findByRole('textbox', { name: 'Most you will pay for a share (US$)' });
  if (typed) type(typed);
};
/** The practice account with this order in it, opened on the order's own screen. */
const opened = async (order: PracticeOrderView, over: { waiting?: WaitingLine[]; finished?: FinishedLine[] } = { waiting: [WAITING] }) => {
  account = { ...ACCOUNT, ...over, setAside: over.waiting ? 903 : undefined };
  replies.view = [{ body: { ok: true, order } }];
  render(<PaperBotView />);
  fireEvent.click(await screen.findByRole('button', { name: /^NWR/ }));
  await screen.findByRole('heading', { level: 1, name: 'NWR limit order' });
};

describe('how should it buy?', () => {
  it('offers the two that work, each with what it does, beside the price and its day', async () => {
    await picker();
    expect(await screen.findByText('US$190.00')).toBeTruthy();
    expect(screen.getByText('Buys now, at the latest price.')).toBeTruthy();
    expect(screen.getByText('Waits, then buys at your price or less.')).toBeTruthy();
    expect(screen.getByText(/^Prices: Yahoo Finance, .*close$/)).toBeTruthy();
    // Selling is the other side of the switch (sell-ticket.test.tsx). A short is not offered until it works.
    expect(screen.queryByText(/sells|short|stop/i)).toBeNull();
  });
});

describe('the limit ticket', () => {
  it('says what is set aside, for how many shares and until when, before anything is placed', async () => {
    await ticket();
    expect(button('Enter your price first')).toHaveProperty('disabled', true);
    type('180');
    expect(document.querySelector('[data-set-aside]')!.textContent).toBe('US$903 is set aside for 5 shares.');
    expect(screen.getByText('If it has not bought by Mon 8 Mar, the order ends and the money comes back.')).toBeTruthy();
    expect(document.querySelector('[data-order-line]')!.getAttribute('aria-label')).toMatch(/Your price is US\$180\.00\.$/);
    fireEvent.click(screen.getByRole('radio', { name: 'US$2,000' }));
    expect(document.querySelector('[data-set-aside]')!.textContent).toMatch(/for 11 shares/);
    expect(sent.map(({ action }) => action)).toEqual(['offer']);
  });

  it.each([['195', 'This is above the price, so pick Market to buy now.'], ['190', 'This is the price now, so pick Market to buy now.'], ['abc', 'Enter a price.']])('does not place %s, and says why', async (typed, why) => {
    await ticket(typed);
    expect(screen.getByText(why)).toBeTruthy();
    expect(button('Fix your price first')).toHaveProperty('disabled', true);
    expect(button('Place the pretend order')).toBeNull();
  });

  it('says a price far under the days in words, and does not flatten the line to fit it', async () => {
    await ticket('18');
    expect(screen.getByText('Your price is below this picture.')).toBeTruthy();
    expect(document.querySelector('[data-your-price]')).toBeNull();
    type('180');
    expect(document.querySelector('[data-your-price]')).toBeTruthy();
  });

  it('offers the amount that buys one share when the picked one does not', async () => {
    replies.offer = [{ body: { ...OFFER, price: 1500, line: [] } }];
    await ticket('1400');
    expect(screen.getByText('One share could cost US$1,403.00.')).toBeTruthy();
    fireEvent.click(button('Use US$2,000 instead')!);
    expect(button('Place the pretend order')).toBeTruthy();
  });

  it('places the order and opens its own screen, then the account again', async () => {
    replies.place = [{ body: { ok: true, id: 'x' } }];
    replies.view = [{ body: { ok: true, order: ORDER } }];
    await ticket('180');
    fireEvent.click(button('Place the pretend order')!);
    expect(await screen.findByText('Still waiting')).toBeTruthy();
    const placed = sent.find(({ action }) => action === 'place')!;
    expect(placed).toMatchObject({ symbol: 'NWR', shares: 5, limit: 180 });
    expect(sent.find(({ action }) => action === 'view')!.id).toBe(placed.id);
    fireEvent.click(button('Back')!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Practice account' })).toBeTruthy();
  });

  it('sends the same order again after a lost answer, and lets nothing about it change', async () => {
    replies.place = ['lost', { body: { ok: true, id: 'x' } }];
    replies.view = [{ body: { ok: true, order: ORDER } }];
    await ticket('180');
    fireEvent.click(button('Place the pretend order')!);
    expect(await screen.findByText('Press it again: the order is never placed twice.')).toBeTruthy();
    expect((price().closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect(button('Change company')).toBeNull();
    fireEvent.click(button('Place the same order again')!);
    await screen.findByText('Still waiting');
    const [first, second] = sent.filter(({ action }) => action === 'place');
    expect(second).toEqual(first);
  });

  it('shows the new price when it has moved, and places nothing by itself', async () => {
    replies.offer = [{ body: OFFER }, { body: { ...OFFER, price: 179 } }];
    replies.place = [{ body: { ok: false, checkAgain: true, reason: 'No order was placed because the share is now at your price or under it.' } }];
    await ticket('180');
    fireEvent.click(button('Place the pretend order')!);
    expect(await screen.findByText('US$179.00')).toBeTruthy();
    expect(screen.getByText('No order was placed because the share is now at your price or under it.')).toBeTruthy();
    expect(screen.getByText('This is above the price, so pick Market to buy now.')).toBeTruthy();
    expect(sent.filter(({ action }) => action === 'place')).toHaveLength(1);
  });

  it('says nothing was bought or placed when no price came, and tries again', async () => {
    replies.offer = ['lost', { body: OFFER }];
    await picker();
    fireEvent.click(button(/^Limit/)!);
    expect(await screen.findByText('Lyra could not read a price just now.')).toBeTruthy();
    expect(screen.getByText('Nothing was bought and no new order was placed.')).toBeTruthy();
    fireEvent.click(button('Try again')!);
    expect(await screen.findByRole('textbox', { name: /Most you will pay/ })).toBeTruthy();
  });
});

describe('the practice account with an order waiting', () => {
  it('lists it with when it ends, and shows its cash as its own part even before a first trade', async () => {
    account = { ...ACCOUNT, waiting: [WAITING], setAside: 903 };
    render(<PaperBotView />);
    const card = within(await screen.findByRole('region', { name: 'Pretend orders waiting' }));
    expect(card.getByText('Limit US$180: buy 5')).toBeTruthy();
    expect(card.getByText('Ends 8 Mar')).toBeTruthy();
    const keys = within(screen.getByRole('list', { name: 'Where the pretend money sits' }));
    expect(keys.getByText('Waiting').closest('li')!.textContent).toBe('WaitingUS$903');
    expect(keys.getByText('Free').closest('li')!.textContent).toBe('FreeUS$9,097');
    expect(screen.queryByText('No pretend trades yet')).toBeNull();
  });

  it('says one it could not check is not checked, and draws no bar when a part of it is not known', async () => {
    account = { ...ACCOUNT, waiting: [{ ...WAITING, notChecked: true, setAside: null }], setAside: 0 };
    render(<PaperBotView />);
    expect(await screen.findByText('Limit US$180: not checked')).toBeTruthy();
    expect(document.querySelector('[data-where-it-sits]')).toBeNull();
  });

  it.each<[FinishedLine['end'], string]>([['ended', 'Limit ended 8 Mar: nothing bought'], ['filled', 'Limit bought 8 Mar'], ['short', 'Limit ended 8 Mar: not enough practice cash']])('lists one that is over (%s) until it has been opened', async (end, words) => {
    await opened({ ...ORDER, outcome: { state: 'cancelled' } }, { finished: [{ id: 'order-1', symbol: 'NWR', end, on: '2027-03-08' }] });
    fireEvent.click(button('See your practice account')!);
    await screen.findByRole('heading', { level: 1, name: 'Practice account' });
    expect(screen.queryByText(words)).toBeNull();
    cleanup();
    localStorage.clear();
    render(<PaperBotView />);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it('still lists one that ended after it was opened, since what was read then was that it waits', async () => {
    await opened(ORDER);
    account = { ...ACCOUNT, finished: [{ id: 'order-1', symbol: 'NWR', end: 'filled', on: '2026-12-11' }] };
    fireEvent.click(button('Back')!);
    expect(await screen.findByText('Limit bought 11 Dec')).toBeTruthy();
  });

  it('says so when Lyra could not read which orders have ended', async () => {
    account = { ...ACCOUNT, finishedNotRead: true };
    render(<PaperBotView />);
    expect(await screen.findByText('Lyra could not read which pretend orders have ended just now.')).toBeTruthy();
  });
});

describe("an order's own screen", () => {
  it('shows the last close against the price, a bar a day, and how long is left', async () => {
    await opened(ORDER);
    expect(screen.getByText('Buy 5 at US$180.00 or less')).toBeTruthy();
    expect(screen.getByText('US$185.50')).toBeTruthy();
    expect(screen.getByText('US$5.50 above your price')).toBeTruthy();
    expect(screen.getByText('Yahoo Finance, Thu 10 Dec close')).toBeTruthy();
    expect(document.querySelectorAll('[data-bar]')).toHaveLength(3);
    // His price starts at the first day that could buy, the second bar of three.
    expect((document.querySelector('[data-your-price]') as HTMLElement).style.left).toMatch(/^33\.3/);
    expect(document.querySelector('[data-wait-bar]')!.getAttribute('aria-label')).toBe('Waits from Wed 9 Dec to Mon 8 Mar. Now Thu 10 Dec.');
  });

  it('is cancelled in one press, says the cash is back, and can be placed again without placing anything', async () => {
    replies.cancel = [{ body: { ok: true, order: { ...ORDER, outcome: { state: 'cancelled' } } } }];
    await opened(ORDER);
    expect(screen.getByText('US$903 of practice cash comes back if you cancel.')).toBeTruthy();
    fireEvent.click(button('Cancel the pretend order')!);
    expect(await screen.findByText('US$903 is back in your practice cash.')).toBeTruthy();
    fireEvent.click(button('Place it again')!);
    expect(await screen.findByDisplayValue('180.00')).toBeTruthy();
    expect(sent.map(({ action }) => action)).toEqual(['view', 'cancel', 'offer']);
  });

  it('stays as it was when it could not be cancelled', async () => {
    replies.cancel = ['lost'];
    await opened(ORDER);
    fireEvent.click(button('Cancel the pretend order')!);
    expect(await screen.findByText('Lyra did not get an answer, so open this order again to see if it was cancelled.')).toBeTruthy();
    expect(screen.getByText('Still waiting')).toBeTruthy();
  });

  it('says it was bought when it was, even to someone who had just pressed cancel', async () => {
    replies.cancel = [{ body: { ok: true, order: { ...ORDER, bars: [...ORDER.bars, bar('2026-12-11', 183, 184, 179.6, 181)], outcome: { state: 'filled', on: '2026-12-11', price: 180, paid: 903, open: false, low: 179.6 } } } }];
    await opened(ORDER);
    await act(async () => void fireEvent.click(button('Cancel the pretend order')!));
    expect(await screen.findByText('Bought Fri 11 Dec')).toBeTruthy();
    expect(screen.getByText('a share')).toBeTruthy();
    expect(screen.getByText('US$903 in all, with the fee')).toBeTruthy();
    for (const words of ['Your price was reached.', "The day's low was US$179.60.", 'A real order can still miss.']) expect(screen.getByText(words)).toBeTruthy();
    expect(document.querySelector('[data-bought]')).toBeTruthy();
    expect(button(/cancel/i)).toBeNull();
  });

  it('says how close it came when it ended with nothing bought', async () => {
    await opened({ ...ORDER, today: '2027-03-09', outcome: { state: 'ended', unreadDay: null, lows: [{ day: '2026-12-09', low: 185 }, { day: '2027-02-03', low: 181.2 }, { day: '2027-03-08', low: 188 }] } });
    expect(screen.getByText('Ended Mon 8 Mar')).toBeTruthy();
    expect(screen.getByText('It came within US$1.20.')).toBeTruthy();
    expect(screen.getByText('The lowest was US$181.20, on Wed 3 Feb.')).toBeTruthy();
    expect(button(/cancel/i)).toBeNull();
  });

  it('says which day it could not read when it ended, and draws no line for days it did not check', async () => {
    await opened({ ...ORDER, today: '2027-03-09', outcome: { state: 'ended', unreadDay: '2027-01-14', lows: [] } });
    expect(screen.getByText('No prices for Thu 14 Jan.')).toBeTruthy();
    expect(screen.getByText('Lyra stopped checking there, so it cannot say if it would have bought.')).toBeTruthy();
    expect(document.querySelector('[data-order-line]')).toBeNull();
    expect(screen.queryByText(/It came within/)).toBeNull();
  });

  it('says it is not being checked and why, and can still be cancelled', async () => {
    await opened({ ...ORDER, outcome: { state: 'not_checked', what: { day: '2026-12-15' } } });
    expect(screen.getByText('Your order is not being checked.')).toBeTruthy();
    expect(screen.getByText(/No prices for Tue 15 Dec\./)).toBeTruthy();
    expect(button('Try again')).toBeTruthy();
    expect(button('Cancel the pretend order')).toBeTruthy();
  });
});

describe('the company before a kind is picked', () => {
  const accounts = (on: boolean) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', on ? 'https://example.supabase.co' : '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', on ? 'test-anon-key' : '');
  };
  afterEach(() => vi.unstubAllEnvs());

  it('does not say a price is missing on a copy with no accounts, where none was asked for', async () => {
    accounts(false);
    replies.offer = [{ body: { ok: false, wait: true, reason: 'A waiting order is kept in an account, and this copy of Lyra has none.' } }];
    await picker();
    expect(await screen.findByText('Price not read yet')).toBeTruthy();
    expect(screen.queryByText('No price read')).toBeNull();
  });

  it.each([
    ['did not come', { status: 500, body: { ok: false, reason: 'Lyra could not read a price just now, so try again.' } }],
    ['is too old to try', { body: { ok: false, wait: true, reason: 'The latest price Lyra has for this is from 26 Oct, so it can’t be tried yet.' } }],
  ])('says so when a price was asked for and %s', async (_, reply) => {
    accounts(true);
    replies.offer = [reply];
    await picker();
    expect(await screen.findByText('No price read')).toBeTruthy();
    expect(screen.queryByText('Price not read yet')).toBeNull();
  });
});
