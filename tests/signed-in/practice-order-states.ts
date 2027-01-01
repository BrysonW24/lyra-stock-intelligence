import type { Page } from '@playwright/test';
import type { PracticeLimitOffer, PracticeOrderView, PracticeSaleView } from '../../src/lib/trading/practice-orders';
import type { PracticeSaleOffer } from '../../src/lib/trading/practice-sales';
import type { PracticeShortOffer, PracticeShortView, StartAgainOffer } from '../../src/lib/trading/practice-shorts';
import type { LastAccount } from '../../src/lib/trading/short-rules';
import { expect } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

/**
 * A pretend limit order from the pick to its end (practice-account-orders-v3.html, frames 2, 4 and 8 and W1 to W10), and
 * a sale of six shares held (frames 3, 6, 7, 9 and 10), and a pretend short (practice-account-orders-v3-b.html, S1 to S11), for a company that does not exist. The answers are the ones the server gives (practice-orders.test.ts), so no picture
 * depends on the day or on a saved order.
 */
const weekdays = (from: string, count: number) => {
  const days: string[] = [];
  for (let at = Date.parse(from); days.length < count; at += 86_400_000) if (new Date(at).getUTCDay() % 6) days.push(new Date(at).toISOString().slice(0, 10));
  return days;
};
/** A made-up walk that ends at `to`. */
const walk = (place: number, count: number, to: number) => Math.round((to + Math.sin(place / 5) * 4 - Math.sin((count - 1) / 5) * 4 + (count - 1 - place) * 0.06) * 100) / 100;
const OFFER: PracticeLimitOffer = {
  ok: true, symbol: 'NWR', company: 'Northwind Robotics', price: 190, currency: 'USD', move: { text: '+0.8% on Tuesday', tone: 'up' }, from: { sessions: [{ market: 'US', open: false, day: '2026-12-08' }] },
  account: 'USD', cash: 5000, money: { perUnit: 1, changes: false }, rate: null, smallest: 500, amounts: [500, 1000, 2000], firstDay: '2026-12-09', endsOn: '2027-03-08',
  line: weekdays('2026-09-09', 65).map((day, place) => ({ day, close: walk(place, 65, 190) })),
};
const bar = (day: string, open: number, high: number, low: number, close: number) => ({ day, range: { open, high, low }, close });
const BARS = [bar('2026-12-04', 192, 193.4, 188.6, 189), bar('2026-12-07', 189.4, 191.2, 187.1, 188.5), bar('2026-12-08', 188.7, 191, 187.8, 190), bar('2026-12-09', 188.2, 189.6, 184.9, 186), bar('2026-12-10', 184.3, 186.1, 181.2, 185.5)];
const ORDER: PracticeOrderView = {
  id: 'order-1', symbol: 'NWR', currency: 'USD', quantity: 5, limit: 180, split: false, placedOn: '2026-12-08', firstDay: '2026-12-09', endsOn: '2027-03-08', today: '2026-12-10',
  setAside: { amount: 903, currency: 'USD' }, bars: BARS, outcome: { state: 'waiting' },
};
const FILLED: PracticeOrderView = { ...ORDER, today: '2026-12-11', bars: [...BARS.slice(1), bar('2026-12-11', 183.4, 184.2, 179.6, 181.3)], outcome: { state: 'filled', on: '2026-12-11', price: 180, paid: 903, open: false, low: 179.6 } };
const CHECKED = weekdays('2026-12-09', 64);
/** The reader's own reason on an order (practice-limit-reason-v3.html). */
const GIVEN = { why: 'It is a good company, but only at a lower price.', wrongIf: 'fund' as const, lookAgainDays: 20 as const };
const WAITING_WHY: PracticeOrderView = { ...ORDER, reason: { given: GIVEN, bought: null } };
const FILLED_WHY: PracticeOrderView = { ...FILLED, reason: { given: GIVEN, bought: { on: '2026-12-11', days: [{ days: 5, on: '2026-12-18' }, { days: 20, on: '2027-01-12' }, { days: 60, on: '2027-03-11' }] } } };
const ENDED: PracticeOrderView = { ...ORDER, today: '2027-03-09', outcome: { state: 'ended', unreadDay: null, lows: CHECKED.map((day, place) => ({ day, low: day === '2027-02-03' ? 181.2 : Math.max(182.4, walk(place, CHECKED.length, 188)) })) } };
const UNREAD: PracticeOrderView = { ...ORDER, today: '2027-03-09', outcome: { state: 'ended', unreadDay: '2027-01-14', lows: [] } };
const NOT_CHECKED: PracticeOrderView = { ...ORDER, today: '2026-12-16', outcome: { state: 'not_checked', what: { day: '2026-12-15' } } };

const ACCOUNT = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 5000, equity: 5000, equityCurve: [5000],
  realisedPnl: 0, closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD', setAside: 903,
  waiting: [{ id: 'order-1', symbol: 'NWR', quantity: 5, limit: 180, currency: 'USD', setAside: 903, endsOn: '2027-03-08' }],
};

/** Six shares bought at US$150 each, last priced at US$150. */
const SALE_OFFER: PracticeSaleOffer = {
  ok: true, symbol: 'NWR', company: 'Northwind Robotics', price: 150, currency: 'USD', from: OFFER.from, oldDay: null, shares: 6, paid: 150, now: { price: 149.85, bringsIn: 896.1, currencyCost: false }, account: 'USD', waiting: null,
  firstDay: '2026-12-09', endsOn: '2027-03-08', line: weekdays('2026-09-09', 65).map((day, place) => ({ day, close: walk(place, 65, 150) })),
  fall: { percent: 8.2, from: { day: '2026-08-18', price: 160 }, to: { day: '2026-08-19', price: 146.9 }, since: null },
};
const SALE_BARS = [bar('2026-12-04', 154, 155.4, 151.2, 152), bar('2026-12-07', 152.2, 153.1, 148.8, 149.4), bar('2026-12-08', 149, 152, 147.4, 150), bar('2026-12-09', 148, 151, 144, 147)];
const GAP = bar('2026-12-10', 126, 130, 124, 128.2);
const STOP: PracticeSaleView = {
  id: 'order-1', symbol: 'NWR', currency: 'USD', quantity: 6, sells: 'stop', stop: 140, limit: null, held: 6, paid: 150, split: false, placedOn: '2026-12-08', firstDay: '2026-12-09', endsOn: '2027-03-08', today: '2026-12-10',
  bars: SALE_BARS, outcome: { state: 'waiting', stopReachedOn: null },
};
const JUMPED: PracticeSaleView = { ...STOP, held: 0, paid: null, bars: [...SALE_BARS, GAP], outcome: { state: 'filled', on: '2026-12-10', price: 125.87, made: -144.78, day: GAP.range } };
const PAST_BOTH: PracticeSaleView = { ...STOP, sells: 'stop_limit', limit: 135, bars: [...SALE_BARS, GAP], outcome: { state: 'waiting', stopReachedOn: '2026-12-10' } };
const PAST_BOTH_WEEK: PracticeSaleView = {
  ...PAST_BOTH, today: '2026-12-18',
  bars: [bar('2026-12-14', 128, 130, 127, 129), bar('2026-12-15', 129, 131, 128, 128.5), bar('2026-12-16', 128.5, 130, 126, 127), bar('2026-12-17', 127, 131.5, 126.5, 131), bar('2026-12-18', 131, 132, 129, 130)],
};
const STOP_ENDED: PracticeSaleView = { ...STOP, today: '2027-03-09', outcome: { state: 'ended', highs: [], unreadDay: null } };

const HOLDING = {
  ...ACCOUNT, positions: [{ symbol: 'NWR', quantity: 6, avgEntryPrice: 150, currentPrice: 150, marketValue: 900, unrealisedPnl: -3, unrealisedPnlPct: -0.3, currency: 'USD' }], totalInvested: 900, marketValue: 900, unrealisedPnl: -3, unrealisedPnlPct: -0.3,
  openPositions: 1, fillCount: 1, equity: 4997, setAside: 0, waiting: [{ id: 'order-1', symbol: 'NWR', quantity: 6, sells: 'stop', stop: 140, limit: null, currency: 'USD', setAside: 0, endsOn: '2027-03-08' }],
};

/** Ten shares shorted at a price of US$100, with the figures the drawing prints. */
const SHORT_OFFER: PracticeShortOffer = { ...OFFER, price: 100, move: { text: '-0.4% on Tuesday', tone: 'down' } };
const SHORT_BARS = [bar('2026-12-09', 101, 106, 100, 104), bar('2026-12-10', 104, 118, 103, 116), bar('2026-12-11', 117, 139, 116, 137)];
const REACHED = bar('2026-12-14', 145, 152, 144, 150);
const LEAPT = bar('2026-12-14', 160, 165, 157, 163);
const SHORT: PracticeShortView = {
  id: 'short-1', symbol: 'NWR', currency: 'USD', quantity: 10, soldAt: 99.9, broughtIn: 996, setAside: 499.5, closesAt: 149.1, split: false, firstDay: '2026-12-08', bars: SHORT_BARS,
  outcome: { state: 'open', price: 104, from: OFFER.from, oldDay: null, lost: 44, unread: null },
};
const SHORT_OVER: PracticeShortView = { ...SHORT, outcome: { state: 'open', price: 160, from: OFFER.from, oldDay: null, lost: 604, unread: null } };
const SHORT_CLOSED: PracticeShortView = { ...SHORT, bars: [...SHORT_BARS, REACHED], outcome: { state: 'closed', on: '2026-12-14', price: 149.25, lost: 499.5, day: REACHED.range, more: 0, below: null } };
const SHORT_JUMPED: PracticeShortView = { ...SHORT, bars: [...SHORT_BARS, LEAPT], outcome: { state: 'closed', on: '2026-12-14', price: 160.16, lost: 608.6, day: LEAPT.range, more: 109.1, below: null } };
const SHORT_PAST_ALL: PracticeShortView = {
  ...SHORT, quantity: 20, broughtIn: 1995, setAside: 999, closesAt: 149.4, bars: [...SHORT_BARS, LEAPT],
  outcome: { state: 'closed', on: '2026-12-14', price: 160.16, lost: 1211.4, day: LEAPT.range, more: 212.4, below: { had: 1100, lost: 1211.4, now: -111.4, currency: 'USD' } },
};
const SHORT_UNREAD: PracticeShortView = { ...SHORT, outcome: { state: 'open', price: 137, from: OFFER.from, oldDay: null, lost: 374, unread: { what: { day: '2026-12-14' }, lastRead: { day: '2026-12-11', close: 137, lost: 374 } } } };
const LAST: LastAccount = { endedOn: '2026-12-14', worth: -111.4, currency: 'USD', lost: { amount: 1211.4, symbols: ['NWR'] }, shortId: 'short-1' };
const AGAIN: StartAgainOffer = { ok: true, account: 'acct-1', starts: { cash: 5000, currency: 'USD' }, open: [], count: 0, last: { worth: LAST.worth, currency: 'USD', lost: LAST.lost } };
const PLAIN = { ...ACCOUNT, setAside: undefined, waiting: undefined, shortsKept: true };
const SHORTED = { ...PLAIN, equity: 4956, unrealisedPnl: -44, openPositions: 1, fillCount: 1, shorts: [{ id: 'short-1', symbol: 'NWR', quantity: 10, soldAt: 99.9, closesAt: 149.1, currentPrice: 104, currency: 'USD', setAside: 499.5, made: -44 }], behindShorts: 455.5 };
const BELOW = { ...PLAIN, startingEquity: 1100, equity: -111.4, realisedPnl: -1211.4, closedTrades: 1, fillCount: 1, closedShorts: [{ id: 'short-1', symbol: 'NWR', on: '2026-12-14', made: -1211.4, itself: true, jumped: true }], belowNought: -111.4 };

/** `again` is the answer to "Start again?", `after` the account once that is pressed and `pressed` the answer to it. */
const shorts = (account: object, short: PracticeShortView = SHORT, again: object = AGAIN, after: object = account, pressed: object = { ok: true }) => async (page: Page) => {
  let now = account;
  await page.route('**/api/reference/stocks*', (route) => route.fulfill({ json: { stocks: [{ symbol: 'NWR', name: 'Northwind Robotics' }] } }));
  await page.route('**/api/names-scored', (route) => route.fulfill({ json: { symbols: ['NWR'] } }));
  await page.route('**/api/trading/paper-account', (route) => route.fulfill({ json: now }));
  await page.route('**/api/trading/practice-orders', (route) => {
    const { action } = route.request().postDataJSON() as { action: string };
    if (action === 'short_offer') return route.fulfill({ json: SHORT_OFFER });
    if (action === 'start_again_offer') return route.fulfill({ json: again });
    if (action === 'start_again') {
      now = after;
      return route.fulfill({ json: pressed });
    }
    return route.fulfill({ json: { ok: true, id: short.id, short } });
  });
};

const answers = (order: PracticeOrderView | PracticeSaleView) => async (page: Page) => {
  await page.route('**/api/reference/stocks*', (route) => route.fulfill({ json: { stocks: [{ symbol: 'NWR', name: 'Northwind Robotics' }] } }));
  await page.route('**/api/names-scored', (route) => route.fulfill({ json: { symbols: ['NWR'] } }));
  await page.route('**/api/trading/paper-account', (route) => route.fulfill({ json: order.sells ? HOLDING : ACCOUNT }));
  await page.route('**/api/trading/practice-orders', (route) => {
    const { action } = route.request().postDataJSON() as { action: string };
    if (action === 'offer') return route.fulfill({ json: order.sells ? OFFER : { ...OFFER, asksReason: true } });
    if (action === 'sell_offer') return route.fulfill({ json: SALE_OFFER });
    if (action === 'sell_now') return route.fulfill({ json: { ok: true, symbol: 'NWR', shares: 6, price: 149.85, currency: 'USD', made: -6.9 } });
    if (action === 'place' || action === 'sell') return route.fulfill({ json: { ok: true, id: order.id } });
    return route.fulfill({ json: { ok: true, order: action === 'cancel' ? { ...order, outcome: { state: 'cancelled' } } : order } });
  });
};
const fits = (page: Page) => phoneFit(page, page.locator('main').first());
const picker = async (page: Page) => {
  await page.getByRole('button', { name: 'Propose a practice trade' }).click();
  await page.getByRole('textbox', { name: 'Which company?' }).fill('Northwind');
  await page.getByRole('button', { name: /Northwind Robotics/ }).click();
  await expect(page.getByText('US$190.00')).toBeVisible();
};
const limit = (price: string, says: string) => async (page: Page) => {
  await picker(page);
  await page.getByRole('button', { name: /^Limit/ }).click();
  await page.getByRole('textbox', { name: /Most you will pay/ }).fill(price);
  await expect(page.getByRole('button', { name: says })).toBeVisible();
  await fits(page);
};
const opened = (says: string) => async (page: Page) => {
  await page.getByRole('button', { name: /^NWR/ }).click();
  await expect(page.getByText(says).first()).toBeVisible();
  await fits(page);
};

/** The selling side of the ticket, at one kind of sale with its prices typed. */
const selling = (kind: RegExp, prices: Record<string, string>, button: string) => async (page: Page) => {
  await page.getByRole('button', { name: 'Propose a practice trade' }).click();
  await page.getByRole('radio', { name: 'Selling' }).click();
  await expect(page.getByText('How should it sell?')).toBeVisible();
  await page.getByRole('button', { name: kind }).click();
  for (const [label, price] of Object.entries(prices)) await page.getByRole('textbox', { name: label }).fill(price);
  await expect(page.getByRole('button', { name: button })).toBeVisible();
  await fits(page);
};
/** The sale's own screen, from its row in the list of orders that wait. */
const sale = (says: string) => async (page: Page) => {
  await page.getByRole('button', { name: /^NWR.*(sell|sold)/i }).first().click();
  await expect(page.getByText(says).first()).toBeVisible();
  await fits(page);
};

const shortTicket = async (page: Page) => {
  await page.getByRole('button', { name: 'Propose a practice trade' }).click();
  await page.getByRole('radio', { name: 'Shorting' }).click();
  await page.getByRole('textbox', { name: 'Which company?' }).fill('Northwind');
  await page.getByRole('button', { name: /Northwind Robotics/ }).click();
  await expect(page.getByRole('button', { name: 'Short 10 with pretend money' })).toBeVisible();
  await fits(page);
};
/** The short's own screen, from its row in the account. */
const shortOpened = (row: RegExp, says: string) => async (page: Page) => {
  await page.getByRole('button', { name: row }).click();
  await expect(page.getByText(says).first()).toBeVisible();
  await fits(page);
};
const seen = (says: string) => async (page: Page) => {
  await expect(page.getByText(says).first()).toBeVisible();
  await fits(page);
};
const startAgain = (says: string) => async (page: Page) => {
  await page.getByRole('button', { name: 'Start again with pretend money' }).click();
  await seen(says)(page);
};

const at = { path: '/paper-bot', user: reader('alerts-reader@example.test'), darkToo: true, before: answers(ORDER) };
export const PRACTICE_ORDER_STATES = [
  { ...at, name: 'practice-order-kind', open: async (page: Page) => { await picker(page); await fits(page); } },
  { ...at, name: 'practice-order-limit', open: limit('180', 'Place the pretend order') },
  { ...at, name: 'practice-order-limit-wrong', open: limit('195', 'Fix your price first') },
  {
    ...at, name: 'practice-order-limit-reason',
    open: async (page: Page) => {
      await limit('180', 'Place the pretend order')(page);
      await page.getByRole('button', { name: /^Your reason/ }).click();
      await page.getByRole('textbox', { name: 'Why this one?' }).fill(GIVEN.why);
      await page.getByText('It trails the index fund').click();
      await page.getByRole('button', { name: 'Day 20' }).click();
      await expect(page.getByText('The dates are set when it buys.')).toBeVisible();
      await fits(page);
    },
  },
  { ...at, name: 'practice-order-waiting', open: opened('Still waiting') },
  { ...at, name: 'practice-order-waiting-reason', before: answers(WAITING_WHY), open: opened('Your reason, as you wrote it') },
  { ...at, name: 'practice-order-bought-reason', before: answers(FILLED_WHY), open: opened('See it in Track Record') },
  { ...at, name: 'practice-order-ended-reason', before: answers({ ...ENDED, reason: { given: GIVEN, bought: null } }), open: opened('Nothing was bought, so there is nothing to check.') },
  { ...at, name: 'practice-order-bought', before: answers(FILLED), open: opened('Bought Fri 11 Dec') },
  { ...at, name: 'practice-order-ended', before: answers(ENDED), open: opened('It came within US$1.20.') },
  { ...at, name: 'practice-order-ended-unread', before: answers(UNREAD), open: opened('Nothing bought') },
  { ...at, name: 'practice-order-not-checked', before: answers(NOT_CHECKED), open: opened('Your order is not being checked.') },
  { ...at, name: 'practice-sell-now', before: answers(STOP), open: selling(/^Market/, {}, 'Close 6 shares with pretend money') },
  { ...at, name: 'practice-sell-limit', before: answers(STOP), open: selling(/^Limit/, { 'Least you will take': '160' }, 'Place the pretend order') },
  { ...at, name: 'practice-sell-stop', before: answers(STOP), open: selling(/^Stop(?!-)/, { 'Your stop': '140' }, 'Set the pretend stop') },
  { ...at, name: 'practice-sell-stop-limit', before: answers(STOP), open: selling(/^Stop-limit/, { 'Your stop': '140', 'Your limit': '135' }, 'Place the pretend order') },
  { ...at, name: 'practice-stop-waiting', before: answers(STOP), open: sale('US$7.00 above your stop') },
  { ...at, name: 'practice-stop-jumped', before: answers(JUMPED), open: sale('It opened at US$126.00, past your stop.') },
  { ...at, name: 'practice-stop-limit-past-both', before: answers(PAST_BOTH), open: sale('The price jumped past both.') },
  { ...at, name: 'practice-stop-limit-week-on', before: answers(PAST_BOTH_WEEK), open: sale('That was on Thu 10 Dec.') },
  { ...at, name: 'practice-stop-ended', before: answers(STOP_ENDED), open: sale('Nothing sells for you now.') },
  { ...at, name: 'practice-short-ticket', before: shorts(PLAIN), open: shortTicket },
  { ...at, name: 'practice-short-listed', before: shorts(SHORTED), open: seen('10 shares owed') },
  { ...at, name: 'practice-short-open', before: shorts(SHORTED), open: shortOpened(/^NWR short/, 'It closes itself at US$149.10.') },
  { ...at, name: 'practice-short-past-its-price', before: shorts(SHORTED, SHORT_OVER), open: shortOpened(/^NWR short/, 'The price is past US$149.10.') },
  { ...at, name: 'practice-short-closed', before: shorts(SHORTED, SHORT_CLOSED), open: shortOpened(/^NWR short/, 'The money set aside is used up.') },
  { ...at, name: 'practice-short-jumped', before: shorts(SHORTED, SHORT_JUMPED), open: shortOpened(/^NWR short/, 'You lost more than you set aside.') },
  { ...at, name: 'practice-short-past-all', before: shorts(BELOW, SHORT_PAST_ALL), open: shortOpened(/Short, 14 Dec/, 'You lost more than you had.') },
  { ...at, name: 'practice-short-unread', before: shorts(SHORTED, SHORT_UNREAD), open: shortOpened(/^NWR short/, 'Lyra cannot tell if this short closed.') },
  { ...at, name: 'practice-below-nought', before: shorts(BELOW), open: seen('No new practice trades') },
  { ...at, name: 'practice-below-nought-sold', before: shorts({ ...BELOW, equity: 228.28, belowNought: 228.28 }), open: seen('You lost more than the cash you had.') },
  { ...at, name: 'practice-start-again', before: shorts(BELOW), open: startAgain('You start with') },
  { ...at, name: 'practice-start-again-unread', before: shorts(BELOW, SHORT, { ok: false, reason: 'Lyra could not start again just now.', lines: ['Nothing was changed.'] }), open: startAgain('Nothing was changed.') },
  {
    ...at, name: 'practice-start-again-failed', before: shorts(BELOW, SHORT, AGAIN, BELOW, { ok: false, reason: 'Lyra could not start again just now.', lines: ['Nothing was changed.'] }),
    open: async (page: Page) => {
      await startAgain('You start with')(page);
      await startAgain('Nothing was changed.')(page);
    },
  },
  {
    ...at, name: 'practice-started-again', before: shorts(BELOW, SHORT, AGAIN, { ...PLAIN, last: LAST }),
    open: async (page: Page) => {
      await startAgain('You start with')(page);
      await startAgain('Last account')(page);
    },
  },
  {
    ...at, name: 'practice-order-cancelled',
    open: async (page: Page) => {
      await opened('Still waiting')(page);
      await page.getByRole('button', { name: 'Cancel the pretend order' }).click();
      await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
      await fits(page);
    },
  },
];
