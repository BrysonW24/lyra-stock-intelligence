// @vitest-environment jsdom
/** A pretend short on the screen: the ticket, its own screen as it goes and as it ends, and starting again, against the answers the server gives (practice-orders.test.ts checks those). */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: (query: string) => (query.trim() ? [{ symbol: 'NWR', name: 'Northwind Robotics', scored: true }] : []) }));
vi.mock('@/components/Insight', () => ({ Insight: () => null }));
vi.mock('@/components/paper-bot/PaperAccountCharts', () => ({ PaperAccountCharts: () => null }));

import { PaperBotView } from '@/components/paper-bot/PaperBotView';
import type { PracticeShortOffer, PracticeShortView, StartAgainOffer } from '@/lib/trading/practice-shorts';
import { shortAt, type LastAccount, type ShortEnd, type ShortLine } from '@/lib/trading/short-rules';
import { LossColumns, priceStep, ShortTrack } from '../ShortPictures';

// Made-up, with the figures practice-account-orders-v3-b.html prints: ten shares shorted at a price of US$100.
const FROM = { sessions: [{ market: 'US' as const, open: false, day: '2026-12-08' }] };
const OFFER: PracticeShortOffer = {
  ok: true, symbol: 'NWR', company: 'Northwind Robotics', price: 100, currency: 'USD', move: { text: '-0.4% on Tuesday', tone: 'down' }, from: FROM,
  account: 'USD', cash: 5000, money: { perUnit: 1, changes: false }, rate: null, smallest: 500, amounts: [500, 1000, 2000],
};
const bar = (day: string, open: number, high: number, low: number, close: number) => ({ day, range: { open, high, low }, close });
const BARS = [bar('2026-12-09', 101, 106, 100, 104), bar('2026-12-10', 104, 118, 103, 116), bar('2026-12-11', 117, 139, 116, 137)];
const SHORT: PracticeShortView = {
  id: 'short-1', symbol: 'NWR', currency: 'USD', quantity: 10, soldAt: 99.9, broughtIn: 996, setAside: 499.5, closesAt: 149.1, split: false, firstDay: '2026-12-08', bars: BARS,
  outcome: { state: 'open', price: 104, from: FROM, oldDay: null, lost: 44, unread: null },
};
const REACHED = bar('2026-12-14', 145, 152, 144, 150);
const LEAPT = bar('2026-12-14', 160, 165, 157, 163);
const CLOSED: PracticeShortView = { ...SHORT, bars: [...BARS, REACHED], outcome: { state: 'closed', on: '2026-12-14', price: 149.25, lost: 499.5, day: REACHED.range, more: 0, below: null } };
const JUMPED: PracticeShortView = { ...SHORT, bars: [...BARS, LEAPT], outcome: { state: 'closed', on: '2026-12-14', price: 160.16, lost: 608.6, day: LEAPT.range, more: 109.1, below: null } };
const PAST_ALL: PracticeShortView = {
  ...SHORT, quantity: 20, broughtIn: 1995, setAside: 999, closesAt: 149.4, bars: [...BARS, LEAPT],
  outcome: { state: 'closed', on: '2026-12-14', price: 160.16, lost: 1211.4, day: LEAPT.range, more: 212.4, below: { had: 1100, lost: 1211.4, now: -111.4, currency: 'USD' } },
};
const LINE: ShortLine = { id: 'short-1', symbol: 'NWR', quantity: 10, soldAt: 99.9, closesAt: 149.1, currentPrice: 104, currency: 'USD', setAside: 499.5, made: -44 };
const END: ShortEnd = { id: 'short-1', symbol: 'NWR', on: '2026-12-14', made: -1211.4, itself: true, jumped: true };
const LAST: LastAccount = { endedOn: '2026-12-14', worth: -111.4, currency: 'USD', lost: { amount: 1211.4, symbols: ['NWR'] }, shortId: 'short-1' };
const AGAIN: StartAgainOffer = { ok: true, account: 'acct-1', starts: { cash: 5000, currency: 'USD' }, open: [], count: 0, last: { worth: -111.4, currency: 'USD', lost: LAST.lost } };
const EMPTY = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 5000, equity: 5000, equityCurve: [], realisedPnl: 0, closedTrades: 0, winRate: 0,
  avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD', shortsKept: true,
};
const WITH_SHORT = { ...EMPTY, equity: 4956, unrealisedPnl: -44, openPositions: 1, fillCount: 1, shorts: [LINE], behindShorts: 455.5 };
const BELOW = { ...EMPTY, startingEquity: 1100, equity: -111.4, realisedPnl: -1211.4, closedTrades: 1, fillCount: 1, closedShorts: [END], belowNought: -111.4 };

type Reply = { status?: number; body: unknown } | 'lost';
type Action = 'short_offer' | 'short' | 'short_view' | 'buy_back' | 'start_again_offer' | 'start_again';
let replies: Partial<Record<Action, Reply[]>>;
let sent: Array<Record<string, unknown> & { action: string }>;
let account: Record<string, unknown>;
beforeEach(() => {
  localStorage.clear();
  replies = { short_offer: [{ body: OFFER }], short_view: [{ body: { ok: true, short: SHORT } }] };
  sent = [];
  account = EMPTY;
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
const says = async (...words: string[]) => { for (const one of words) await waitFor(() => expect(said()).toContain(one)); };
const shorting = async () => {
  render(<PaperBotView />);
  await screen.findByText('No pretend trades yet');
  fireEvent.click(button('Propose a practice trade')!);
  fireEvent.click(screen.getByRole('radio', { name: 'Shorting' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Which company?' }), { target: { value: 'north' } });
  fireEvent.click(button(/Northwind Robotics/)!);
};
/** The practice account with this short in it, opened on its own screen. */
const opened = async (short: PracticeShortView) => {
  account = WITH_SHORT;
  replies.short_view = [{ body: { ok: true, short } }];
  render(<PaperBotView />);
  fireEvent.click(await screen.findByRole('button', { name: /^NWR short/ }));
  await screen.findByRole('heading', { level: 1, name: 'NWR short' });
};

describe('the short ticket', () => {
  it('is not offered until one can be kept', async () => {
    account = { ...EMPTY, shortsKept: undefined };
    render(<PaperBotView />);
    await screen.findByText('No pretend trades yet');
    fireEvent.click(button('Propose a practice trade')!);
    expect(screen.getByRole('radio', { name: 'Selling' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Shorting' })).toBeNull();
  });

  it('says the loss has no limit before the button, with what is set aside and where it closes', async () => {
    await shorting();
    await says('You sell borrowed shares now and must buy them back later, at any price.', 'US$2,010 lost at US$300', 'US$499.50', 'US$149.10', 'A 49% rise uses that up', 'US$993', 'No limit', 'A real short pays one', 'No real money and no real order.');
    expect(screen.getByRole('img', { name: /At nought it gains US\$993, the most it can.*no limit/ })).toBeTruthy();
    const press = button('Short 10 with pretend money')!;
    expect(screen.getByText('Most you can lose').compareDocumentPosition(press) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sent).toEqual([{ action: 'short_offer', symbol: 'NWR' }]);
  });

  it('works the figures out again for another amount, and opens that many', async () => {
    replies.short = [{ body: { ok: true, id: 'short-1' } }];
    await shorting();
    await screen.findByRole('button', { name: 'Short 10 with pretend money' });
    fireEvent.click(screen.getByRole('radio', { name: 'US$2,000' }));
    await says('US$999.00', 'US$149.40');
    fireEvent.click(button('Short 20 with pretend money')!);
    expect(await screen.findByRole('heading', { level: 1, name: 'NWR short' })).toBeTruthy();
    expect(sent.find((one) => one.action === 'short')).toEqual({ action: 'short', id: expect.any(String), symbol: 'NWR', shares: 20, price: 100 });
  });

  it('sends the same one again after no answer, so it is never opened twice', async () => {
    replies.short = ['lost', { body: { ok: true, id: 'short-1' } }];
    await shorting();
    fireEvent.click(await screen.findByRole('button', { name: 'Short 10 with pretend money' }));
    await says('Lyra did not get an answer.', 'the short is never opened twice.');
    fireEvent.click(button('Open the same short again')!);
    await screen.findByRole('heading', { level: 1, name: 'NWR short' });
    const [first, second] = sent.filter((one) => one.action === 'short');
    expect(second).toEqual(first);
  });

  it('says why there is none, with every line of it', async () => {
    replies.short_offer = [{ body: { ok: false, reason: 'Your practice account holds NWR shares.', lines: ['Close those before you short it.'], wait: true } }];
    await shorting();
    await says('Your practice account holds NWR shares.', 'Close those before you short it.');
    expect(button(/^Short/)).toBeNull();
    expect(button('Back to your practice account')).toBeTruthy();
  });

  it('steps the prices in round figures, about half the price at a time', () => {
    expect([100, 190, 8, 42.5, 1234].map(priceStep)).toEqual([50, 100, 4, 20, 600]);
  });

  it('leaves the comma out of a price of four figures, so seven of them fit along the foot', () => {
    const { container } = render(<LossColumns sale={shortAt(2, 1234, false)} price={1234} perUnit={1} account="USD" currency="USD" />);
    expect([...container.querySelectorAll('[data-foot-word]')].map((word) => word.textContent)).toEqual(['0', '600', '1200', '1800', '2400', '3000', '3600']);
  });
});

describe('a short that is open', () => {
  it('keeps the price clear of "No limit" once it is past the one it closes at', () => {
    const now = (price: number) => /<span[^>]*style="([^"]*)"[^>]*>Now /.exec(renderToStaticMarkup(<ShortTrack soldAt={99.9} now={price} closesAt={149.1} currency="USD" />))![1];
    expect(now(160)).toMatch(/^right:max\(64px, /);
    expect(now(101)).toMatch(/^left:/);
  });

  it('is in the account as shares owed, with no limit, and its money has its own part of the bar', async () => {
    account = WITH_SHORT;
    render(<PaperBotView />);
    await says('NWR short', '10 shares owed', '-US$44', 'No limit', 'Behind the short');
  });

  it('says the loss so far, the price it closes at and that a jump goes past it', async () => {
    await opened(SHORT);
    await says('10 shares sold at US$99.90', 'Loss so far', '-US$44.00', 'to what comes next', 'It closes itself at US$149.10.', 'A jump can take it past that.', 'US$996.00', 'US$1,040.00', 'US$499.50');
    expect(screen.getByRole('img', { name: 'Sold at US$99.90, now US$104.00. It closes itself at US$149.10, when the money set aside is used up. A jump can take the loss past that, with no limit.' })).toBeTruthy();
  });

  it('is bought back at the price shown', async () => {
    replies.buy_back = [{ body: { ok: true, short: { ...SHORT, outcome: { state: 'bought_back', on: '2026-12-09', price: 104.1, lost: 48 } } } }];
    await opened(SHORT);
    fireEvent.click(button('Buy back 10 with pretend money')!);
    await says('Bought back Wed 9 Dec', '-US$48.00', 'At US$104.10 a share, with both fees');
    expect(sent.at(-1)).toEqual({ action: 'buy_back', id: 'short-1', price: 104 });
    expect(button(/^Buy back/)).toBeNull();
  });

  it('never says it was bought back when no answer came', async () => {
    replies.buy_back = ['lost'];
    await opened(SHORT);
    fireEvent.click(button('Buy back 10 with pretend money')!);
    await says('Lyra did not get an answer.', 'the shares are never bought back twice.');
    expect(said()).not.toContain('Bought back');
  });

  it('says Lyra cannot tell if it closed when a day is missing, and the loss can be bigger', async () => {
    await opened({ ...SHORT, outcome: { state: 'open', price: 137, from: FROM, oldDay: null, lost: 374, unread: { what: { day: '2026-12-15' }, lastRead: { day: '2026-12-11', close: 137, lost: 374 } } } });
    await says('Prices for Tue 15 Dec could not be read.', 'Lyra cannot tell if this short closed.', 'The loss can be bigger than you see.', 'Loss at the last close read', '-US$374.00', 'No limit');
    expect(button('Try again')).toBeTruthy();
  });

  it('cannot be bought back with no price, and says it is unchanged', async () => {
    await opened({ ...SHORT, outcome: { state: 'open', price: null, from: null, oldDay: null, lost: null, unread: null } });
    await says('Lyra has no price for this share right now.', 'Your short is unchanged.');
    expect(button(/^Buy back/)).toBeNull();
  });
});

describe('a short that closed itself', () => {
  it('says the day, the price and that the money set aside is gone', async () => {
    await opened(CLOSED);
    await says('Closed itself Mon 14 Dec', '-US$499.50', 'At US$149.25 a share, with both fees', 'The money set aside is used up.', 'NWR reached US$149.10, so Lyra bought the shares back.', 'A real broker can act sooner, without asking.');
    expect(document.querySelector('[data-gap]')).toBeNull();
  });

  it('says what a jump took from the practice cash as well', async () => {
    await opened(JUMPED);
    await says('-US$608.60', 'You lost more than you set aside.', 'It opened at US$160.00, past US$149.10.', 'The other US$109.10 came out of your practice cash.');
    expect(document.querySelector('[data-gap="Jump"]')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Lost US$608.60. The loss is US$109.10 more.' })).toBeTruthy();
  });

  it('says so when it took more than they had', async () => {
    await opened(PAST_ALL);
    await says('-US$1,211.40', 'You had', 'US$1,100.00', 'Below nought', '-US$111.40', 'You lost more than you had.', 'With real money you would owe this.');
  });
});

describe('practice cash below nought', () => {
  it('stops new trades, keeps the loss on the page and offers to start again', async () => {
    account = BELOW;
    render(<PaperBotView />);
    await says('Practice cash', '-US$111.40', 'You lost more than you had.', 'With real money you would owe this.', 'No new practice trades', 'What happened', 'Short, 14 Dec', '-US$1,211.40');
    expect(button('Propose a practice trade')).toBeNull();
    fireEvent.click(button(/Short, 14 Dec/)!);
    expect(await screen.findByRole('heading', { level: 1, name: 'NWR short' })).toBeTruthy();
  });

  it('does not say that buys wait for the open, since none can be placed', async () => {
    account = { ...BELOW, buysWait: true };
    render(<PaperBotView />);
    await says('No new practice trades');
    expect(said()).not.toContain('No buys are waiting');
    expect(screen.queryByRole('region', { name: 'Waiting for the open' })).toBeNull();
  });

  it('stays stopped once shares were sold and the cash is back over nought, and says nothing is owed', async () => {
    account = { ...BELOW, equity: 228.28, belowNought: 228.28 };
    render(<PaperBotView />);
    await says('US$228.28', 'You lost more than the cash you had.', 'No new practice trades', 'Start again first.');
    expect(said()).not.toContain('With real money you would owe this.');
    expect(screen.getByRole('img', { name: 'Started with US$1,100.00. Now US$228.28.' })).toBeTruthy();
    expect(button('Propose a practice trade')).toBeNull();
  });

  it('says what the next account starts with and that this one is kept, then opens it', async () => {
    account = BELOW;
    replies.start_again_offer = [{ body: AGAIN }];
    replies.start_again = [{ body: { ok: true } }];
    render(<PaperBotView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start again with pretend money' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Start again?' })).toBeTruthy();
    await says('US$5,000.00', 'Nothing', 'Lost US$1,211.40 on NWR', '-US$111.40', 'Kept');
    account = { ...EMPTY, last: LAST };
    fireEvent.click(button('Start again with pretend money')!);
    await says('No pretend trades yet', 'Last account', 'Lost US$1,211.40 on NWR', 'Ended 14 Dec');
    expect(sent.at(-1)).toEqual({ action: 'start_again', account: 'acct-1' });
    fireEvent.click(button(/^Last account/)!);
    expect(await screen.findByRole('heading', { level: 1, name: 'NWR short' })).toBeTruthy();
  });

  it('names what is still open, since that is closed first', async () => {
    account = BELOW;
    replies.start_again_offer = [{ body: { ...AGAIN, open: ['6 HLG', '1 waiting order'], count: 2 } }];
    render(<PaperBotView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start again with pretend money' }));
    await says('Still open', '6 HLG, 1 waiting order', 'Closed first');
  });

  it('keeps what it said under the notice when nothing was changed, and leaves it out when something may have been', async () => {
    account = BELOW;
    const reason = 'Lyra could not start again just now.';
    replies.start_again_offer = [{ body: AGAIN }];
    replies.start_again = [{ body: { ok: false, reason, lines: ['Nothing was changed.'] } }, { body: { ok: false, reason, lines: ['Some of what was open may be closed.'], changed: true } }];
    render(<PaperBotView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start again with pretend money' }));
    await screen.findByText('You start with');
    fireEvent.click(button('Start again with pretend money')!);
    await says(reason, 'Nothing was changed.', 'You start with', 'Lost US$1,211.40 on NWR');
    fireEvent.click(button('Try again')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Start again with pretend money' }));
    await says('Some of what was open may be closed.');
    expect(said()).not.toContain('You start with');
    expect(sent.filter((one) => one.action === 'start_again_offer')).toHaveLength(2);
  });

  it('says nothing was changed when it could not start again', async () => {
    account = BELOW;
    replies.start_again_offer = [{ body: { ok: false, reason: 'Lyra could not start again just now.', lines: ['Nothing was changed.'] } }];
    render(<PaperBotView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start again with pretend money' }));
    await says('Lyra could not start again just now.', 'Nothing was changed.');
    expect(button('Try again')).toBeTruthy();
  });
});
