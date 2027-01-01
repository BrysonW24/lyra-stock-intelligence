// @vitest-environment jsdom
/** A practice buy that waits for the market to open, on every screen that shows one (practice-next-open-v3.html). What the server does with it is in practice-orders.test.ts. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@/components/Insight', () => ({ Insight: () => null }));

import { PaperBotView } from '@/components/paper-bot/PaperBotView';
import { PracticeOrder } from '@/components/practice/PracticeOrder';
import { PretendTradeSheet } from '@/components/practice/PretendTradeSheet';
import type { NextOpen } from '@/lib/trading/order-rules';
import type { PaperTryOffer } from '@/lib/trading/paper-try';
import type { PracticeOpenView } from '@/lib/trading/practice-orders';

const ID = '5e0a4e0a-1111-4222-8333-444455556666';
/** 10:05am on Wednesday 30 December in Sydney. New York next opens at 1:30am on Thursday there. */
const NOW = '2026-12-29T23:05:00Z';
const OPENS: NextOpen = { at: '2026-12-30T14:30:00.000Z', day: '2026-12-30', exchange: 'US', shut: [], trading: false };
const HOLIDAY: NextOpen = { at: '2027-01-04T14:30:00.000Z', day: '2027-01-04', exchange: 'US', shut: ['2027-01-01'], trading: false };
const OFFER: PaperTryOffer = {
  ok: true, id: 'intent_AAPL_1798585500000', symbol: 'AAPL', company: 'Apple', price: 190, priceFrom: 'Yahoo Finance', priceDay: '2026-12-29', currency: 'USD',
  from: { sessions: [{ market: 'US', open: false, day: '2026-12-29' }] },
  move: { text: '+0.8% on Tuesday', tone: 'up' }, reasons: [], risk: { fact: 'Its biggest fall in the past year was 23%.', from: 'Yahoo' },
  account: 'USD', cash: 5000, rate: null, oneCosts: 193.19, smallest: 500, opens: OPENS,
  sizes: [{ amount: 1000, shares: 5, cost: 953, costOwn: 953, currencyCost: 0, cashLeft: 4047, accountShare: 19, mostShares: false, token: 'token-5' }],
};
const PLACED = { ok: true, order: { symbol: 'AAPL', quantity: 5 }, checks: null, waits: { id: ID, opens: OPENS } };
const VIEW: PracticeOpenView = {
  id: ID, symbol: 'AAPL', company: 'Apple', currency: 'USD', quantity: 5, split: false, placedOn: '2026-12-29', firstDay: '2026-12-30', endsOn: '2027-03-29', today: '2026-12-29',
  opens: OPENS, pressed: 190, score: 68, setAside: { amount: 953, currency: 'USD' }, outcome: { state: 'waiting', opened: false },
};
const ACCOUNT = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 5000, equity: 5000, equityCurve: [], realisedPnl: 0,
  closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD', buysWait: true,
};

type Answer = { status?: number; body: unknown } | 'lost';
let answers: Record<string, Answer[]>;
let sent: Array<{ address: string; body?: Record<string, unknown> }>;
let account: Record<string, unknown>;
beforeEach(() => {
  window.sessionStorage.clear();
  answers = {};
  sent = [];
  account = ACCOUNT;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  vi.stubGlobal('fetch', vi.fn(async (address: string, init?: { body?: string }) => {
    const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    sent.push({ address, body });
    if (address === '/api/trading/paper-account') return Response.json(account);
    if (address === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
    const next = answers[String(body?.action)]?.shift();
    if (!next || next === 'lost') throw new TypeError('Failed to fetch');
    return { status: next.status ?? 200, json: async () => next.body };
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const asked = (action: string) => sent.filter(({ body }) => body?.action === action).map(({ body }) => body);
const THURSDAY = 'The US market opens Thu 1:30am, Sydney time';

async function openSheet(offer: PaperTryOffer = OFFER) {
  answers.offer = [{ body: offer }];
  render(<PretendTradeSheet symbol="AAPL" cameFrom="stock_page" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'US$1,000' }));
}

describe('the buy sheet', () => {
  it('says when it buys, about what it costs, and that the open can differ', async () => {
    await openSheet();
    expect(screen.getByText('Buys when the market next opens')).toBeTruthy();
    expect(screen.getByRole('img', { name: THURSDAY })).toBeTruthy();
    expect(screen.getByText('5 shares, about')).toBeTruthy();
    expect(screen.getByText('The open can cost more or less.')).toBeTruthy();
    expect(button('Buy 5 at the open')).toBeTruthy();
    expect(button(/with pretend money/)).toBeNull();
  });

  it('names the holiday, and gives the date of an open that is days away', async () => {
    await openSheet({ ...OFFER, opens: HOLIDAY });
    expect(screen.getByText('Friday is a US holiday')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The US market opens Tue 1:30am, 5 Jan, Sydney time' })).toBeTruthy();
  });

  it('says it waits after Buy, never that it was bought, and can cancel it there', async () => {
    await openSheet();
    answers.buy = [{ body: PLACED }];
    answers.cancel = [{ body: { ok: true, order: { ...VIEW, outcome: { state: 'cancelled' } } } }];
    fireEvent.click(button('Buy 5 at the open')!);
    expect(await screen.findByText('Waiting for the open')).toBeTruthy();
    expect(screen.queryByText(/You bought|bought/i)).toBeNull();
    expect(screen.getByText('Set aside')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See your practice account' }).getAttribute('href')).toBe('/paper-bot');
    fireEvent.click(button('Cancel this buy')!);
    expect(await screen.findByText('Your buy was cancelled')).toBeTruthy();
    expect(asked('cancel')).toEqual([{ action: 'cancel', id: ID }]);
  });

  it('keeps it waiting on the screen when the cancel got no answer', async () => {
    await openSheet();
    answers.buy = [{ body: PLACED }];
    fireEvent.click(button('Buy 5 at the open')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel this buy' }));
    expect(await screen.findByText(/Lyra did not get an answer/)).toBeTruthy();
    expect(button('Cancel this buy')).toBeTruthy();
    expect(screen.queryByText('Your buy was cancelled')).toBeNull();
  });

  it('is as it was where a buy cannot wait', async () => {
    const { opens: _none, ...atOnce } = OFFER;
    await openSheet(atOnce);
    expect(button('Buy 5 with pretend money')).toBeTruthy();
    expect(screen.queryByText('Buys when the market next opens')).toBeNull();
  });
});

describe('its own screen', () => {
  const show = async (over: Partial<PracticeOpenView>) => {
    answers.view = [{ body: { ok: true, order: { ...VIEW, ...over } } }];
    const onAgain = vi.fn();
    render(<PracticeOrder id={ID} onClose={() => {}} onAgain={onAgain} />);
    await waitFor(() => expect(screen.queryByText(/^AAPL · /)).toBeTruthy());
    return onAgain;
  };

  it('waits, with the opening and the money set aside', async () => {
    await show({});
    expect(screen.getByText('AAPL · waiting')).toBeTruthy();
    expect(screen.getByRole('img', { name: THURSDAY })).toBeTruthy();
    expect(screen.getByText('US$953')).toBeTruthy();
    answers.cancel = [{ body: { ok: true, order: { ...VIEW, outcome: { state: 'cancelled' } } } }];
    fireEvent.click(button('Cancel this buy')!);
    expect(await screen.findByText('US$953 is free to use again.')).toBeTruthy();
    expect(screen.getByText('AAPL · cancelled')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Find an idea to try' }).getAttribute('href')).toBe('/radar');
  });

  it('was bought: the price seen, the price got, all it cost and the score that was kept', async () => {
    await show({ outcome: { state: 'filled', at: OPENS.at, price: 193.2, paid: 969, costs: 3 } });
    expect(screen.getByText('AAPL · bought')).toBeTruthy();
    expect(screen.getByText('Thu 31 Dec, 1:30am Sydney')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'US$190.00 when you pressed Buy, and US$193.20 at the open' })).toBeTruthy();
    expect(screen.getByText('US$3.20 a share more than when you pressed Buy.')).toBeTruthy();
    expect(screen.getByText('With the US$3 cost')).toBeTruthy();
    expect(screen.getByText('US$969')).toBeTruthy();
    expect(screen.getByText('68')).toBeTruthy();
    expect(button('Cancel this buy')).toBeNull();
  });

  it('says less when the open was lower, and shows no score when none is known', async () => {
    await show({ score: null, outcome: { state: 'filled', at: OPENS.at, price: 188, paid: 943, costs: 3 } });
    expect(screen.getByText('US$2.00 a share less than when you pressed Buy.')).toBeTruthy();
    expect(screen.queryByText("Lyra's score when you pressed")).toBeNull();
  });

  it('was not bought: how much short, and the way to try fewer', async () => {
    const onAgain = await show({ outcome: { state: 'short', at: OPENS.at, by: { price: 193.2, cost: 969, cash: 960, currency: 'USD' } } });
    expect(screen.getByText('AAPL · not bought')).toBeTruthy();
    expect(screen.getByText('The open cost more than your practice cash.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'US$9 short' })).toBeTruthy();
    expect(screen.getByText('5 shares at US$193.20, with the US$3 cost.')).toBeTruthy();
    expect(screen.getByText('Your US$960 is free to use.')).toBeTruthy();
    fireEvent.click(button('Try fewer shares')!);
    expect(onAgain).toHaveBeenCalledWith({ symbol: 'AAPL', market: true });
  });

  it('opened with no price yet: still waiting, and can be read again or cancelled', async () => {
    await show({ outcome: { state: 'waiting', opened: true } });
    expect(screen.getByText('The opening price has not come in.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The US market opened Thu 1:30am, Sydney time' })).toBeTruthy();
    expect(button('Try again')).toBeTruthy();
    expect(button('Cancel this buy')).toBeTruthy();
  });
});

describe('the practice account', () => {
  const WAITING = { id: ID, symbol: 'AAPL', company: 'Apple', quantity: 5, limit: null, currency: 'USD', setAside: 953, endsOn: '2027-03-29', opens: OPENS };

  it('shows what waits for the open in its own card, and opens it', async () => {
    account = { ...ACCOUNT, waiting: [WAITING], setAside: 953 };
    render(<PaperBotView />);
    const card = await screen.findByRole('region', { name: 'Waiting for the open' });
    expect(within(card).getByRole('img', { name: THURSDAY })).toBeTruthy();
    expect(within(card).getByText('about US$953')).toBeTruthy();
    expect(screen.queryByText('Pretend orders waiting')).toBeNull();
    answers.view = [{ body: { ok: true, order: VIEW } }];
    await act(async () => void fireEvent.click(within(card).getByRole('button')));
    expect(await screen.findByText('AAPL · waiting')).toBeTruthy();
  });

  it('says how one ended', async () => {
    account = { ...ACCOUNT, fillCount: 1, finished: [{ id: ID, symbol: 'AAPL', end: 'short', on: '2026-12-30', opens: true }] };
    render(<PaperBotView />);
    expect(await screen.findByText('Not bought 30 Dec: not enough practice cash')).toBeTruthy();
  });
});
