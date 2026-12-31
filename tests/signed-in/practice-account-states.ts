import type { Page } from '@playwright/test';
import type { Account } from '../../src/components/paper-bot/paper-bot-types';
import { accountLine, fillsOf, type AccountLineReply, type LineTrade } from '../../src/lib/trading/account-line';
import { expect } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

/**
 * The practice account (practice-account-orders-v3.html, frames 1, 3 and 21) with its line and its position charts
 * (practice-paper-bot-b-v3.html, frames 1, 5, 7 and 11), on made-up figures. Shorts are not built yet.
 */
const EMPTY: Account = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 5000, equity: 5000, equityCurve: [5000],
  realisedPnl: 0, closedTrades: 0, wins: 0, losses: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD',
};
const HELD: Account = {
  ...EMPTY, totalInvested: 1390, marketValue: 1425, unrealisedPnl: 29, unrealisedPnlPct: 2.09, openPositions: 2, fillCount: 2, equity: 5029, equityCurve: [5000, 4998, 5029],
  positions: [
    { symbol: 'NVDA', quantity: 6, avgEntryPrice: 150, currentPrice: 157.5, marketValue: 945, unrealisedPnl: 42, unrealisedPnlPct: 4.67, currency: 'USD' },
    { symbol: 'NFLX', quantity: 5, avgEntryPrice: 98, currentPrice: 96, marketValue: 480, unrealisedPnl: -13, unrealisedPnlPct: -2.65, currency: 'USD' },
  ],
  priceSessions: [{ market: 'US', open: false, day: '2026-12-08' }],
};

const WAITING: Account = {
  ...HELD, setAside: 1363.5,
  waiting: [
    { id: 'order-1', symbol: 'AAPL', quantity: 5, limit: 180, currency: 'USD', setAside: 903, endsOn: '2027-03-08' },
    { id: 'order-2', symbol: 'AMD', quantity: 4, limit: 114.375, currency: 'USD', setAside: 460.5, endsOn: '2027-03-01', notChecked: true },
  ],
  finished: [{ id: 'order-3', symbol: 'MSFT', end: 'ended', on: '2026-12-07' }, { id: 'order-4', symbol: 'NFLX', end: 'filled', on: '2026-12-08' }],
};

/** A sale when the price is old or missing (mockups/sell-old-price), on made-up figures. */
const OLD_PRICE: Account = {
  ...HELD, positions: [{ ...HELD.positions[0]!, oldPriceDay: '2026-10-26', priceDay: '2026-10-26' }, { ...HELD.positions[1]!, priceDay: '2026-12-08' }],
  priceSessions: [{ market: 'US', open: false, day: '2026-12-08', oldest: '2026-10-26' }],
};
const SOLD: Account = {
  ...HELD, positions: [HELD.positions[1]!], totalInvested: 490, marketValue: 480, unrealisedPnl: -13, unrealisedPnlPct: -2.65, openPositions: 1, fillCount: 3,
  equity: 5028, equityCurve: [5000, 4998, 5029, 5028], realisedPnl: 41, closedTrades: 1, wins: 1,
};
const NO_PRICE: Account = {
  ...HELD, marketValue: 1380, unrealisedPnl: -14, unrealisedPnlPct: -1.01, equity: 4986, equityCurve: [5000, 4998, 4986],
  positions: [{ symbol: 'NVDA', quantity: 6, avgEntryPrice: 150, currentPrice: 150, marketValue: 900, unrealisedPnl: -1, unrealisedPnlPct: -0.11, currency: 'USD', priceMissing: true }, HELD.positions[1]!],
};

/** One pretend trade closed as well, so the line has a sale on it, and every price missing (frame 7). */
const TRADED: Account = { ...HELD, equity: 5070, fillCount: 4, realisedPnl: 41, closedTrades: 1, wins: 1, winRate: 100, avgWin: 41 };
const NONE_PRICED: Account = { ...HELD, marketValue: 1390, unrealisedPnl: 0, unrealisedPnlPct: 0, equity: 5000, priceSessions: [], positions: HELD.positions.map((held) => ({ ...held, currentPrice: held.avgEntryPrice, marketValue: held.avgEntryPrice * held.quantity, unrealisedPnl: 0, unrealisedPnlPct: 0, priceMissing: true })) };

/** Weekday closes from a day in October to 8 December, from one price to another with a small regular wobble. */
const DAYS = Array.from({ length: 57 }, (_, day) => new Date(Date.UTC(2026, 9, 13 + day))).filter((day) => day.getUTCDay() % 6 !== 0).map((day) => day.toISOString().slice(0, 10));
const closes = (from: number, to: number) => ({ dates: DAYS, closes: DAYS.map((_, at) => Number((from + ((to - from) * at) / (DAYS.length - 1) + Math.sin(at * 1.3) * from * 0.02).toFixed(2))) });
const CLOSES = { NVDA: closes(146, 157), NFLX: closes(99, 96), AMD: closes(108, 118) };
const bought = (symbol: string, quantity: number, price: number, day: string, sold: LineTrade['sold'] = null): LineTrade => ({ symbol, currency: 'USD', quantity, price, fees: 1, boughtAt: `${day}T16:00:00Z`, became: 1, sold });

/** The line the server would answer with for an account, worked out by the same sums from the made-up closes. */
function lineOf(account: Account): AccountLineReply {
  const trades = [
    bought('NVDA', 6, 150, account === OLD_PRICE ? '2026-10-14' : '2026-10-20'),
    bought('NFLX', 5, 98, '2026-11-09'),
    ...(account.closedTrades ? [bought('AMD', 10, 109, '2026-10-29', { at: '2026-11-24T16:00:00Z', price: 113.3, made: 41, quantity: 10 })] : []),
  ];
  const held = Object.fromEntries(trades.filter(({ sold }) => !sold).map(({ symbol, boughtAt, quantity, price }) => {
    const day = boughtAt.slice(0, 10);
    const { dates, closes: own } = CLOSES[symbol as keyof typeof CLOSES];
    return [symbol, { dates: dates.slice(dates.indexOf(day)), closes: own.slice(dates.indexOf(day)), buys: [{ day, quantity, price }] }];
  }));
  return { line: accountLine(trades, CLOSES, () => 1), fills: fillsOf(trades), held };
}

/** Opens NVDA from its tile, as a reader does before closing it. */
const openTile = (page: Page) => page.locator('[data-open-holding="NVDA"]').click();
const chartUp = (page: Page) => expect(page.getByRole('img', { name: /^Your practice account/ })).toBeVisible();
const askToClose = async (page: Page) => {
  await openTile(page);
  await page.getByRole('button', { name: 'Close practice trade in NVDA' }).click();
  await expect(page.getByRole('button', { name: 'Close 6 shares at the 26 Oct price' })).toBeVisible();
};

const state = (name: string, account: Account, ready: string, next?: (page: Page) => Promise<void>, afterSale?: Account, unread = false) => ({
  name, path: '/paper-bot', user: reader('missed-reader@example.test'), darkToo: true,
  before: async (page: Page) => {
    // Kept for this one page: the account a pretend sale leaves is read only after that sale is sent.
    let sold = false;
    await page.route('**/api/trading/paper-account', (route) => route.fulfill({ json: sold && afterSale ? afterSale : account }));
    await page.route('**/api/trading/paper-account/line', (route) => (unread ? route.fulfill({ status: 503, json: { ok: false } }) : route.fulfill({ json: lineOf(sold && afterSale ? afterSale : account) })));
    await page.route('**/api/trading/notifications', (route) => route.fulfill({ json: { flags: [], channels: [] } }));
    if (afterSale) {
      await page.route('**/api/trading/paper-bot/command', (route) => {
        sold = true;
        return route.fulfill({ json: { ok: true, kind: 'closed', lines: ['Closed 6 NVDA'], sold: { symbol: 'NVDA', quantity: 6, oldPriceDay: '2026-10-26' } } });
      });
    }
  },
  open: async (page: Page) => {
    await expect(page.getByText(ready, { exact: true })).toBeVisible();
    await next?.(page);
    await phoneFit(page, page.locator('main').first());
  },
});

export const PRACTICE_ACCOUNT_STATES = [
  state('practice-account', TRADED, 'Where it sits', chartUp),
  state('practice-account-commands', TRADED, 'Where it sits', async (page) => {
    await chartUp(page);
    await page.locator('summary:visible').filter({ hasText: 'Command line' }).click();
    const pnl = page.getByRole('button', { name: 'pnl', exact: true });
    await expect(pnl).toBeVisible();
    expect((await pnl.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  }),
  state('practice-account-mark', TRADED, 'Where it sits', async (page) => {
    await chartUp(page);
    await page.getByRole('button', { name: /^Sold · 24 Nov 2026/ }).click();
    await expect(page.locator('[data-pin-label]')).toBeVisible();
  }),
  state('practice-account-week', TRADED, 'Where it sits', async (page) => {
    await chartUp(page);
    await page.getByRole('radio', { name: '1W' }).click();
    await expect(page.getByRole('img', { name: /^Your practice account over the week/ })).toBeVisible();
  }),
  state('practice-position', TRADED, 'Where it sits', async (page) => {
    await chartUp(page);
    await openTile(page);
    await expect(page.getByRole('dialog', { name: 'NVDA' })).toBeVisible();
  }),
  state('practice-account-unread', NONE_PRICED, 'Prices could not be read just now.', undefined, undefined, true),
  state('practice-account-line-unread', HELD, 'Prices could not be read just now.', undefined, undefined, true),
  state('practice-account-waiting', WAITING, 'Pretend orders waiting'),
  state('practice-account-new', EMPTY, 'Nothing bought yet'),
  state('practice-sell-old-price', OLD_PRICE, 'Where it sits', askToClose),
  state('practice-sold-old-price', OLD_PRICE, 'Where it sits', async (page) => {
    await askToClose(page);
    await page.getByRole('button', { name: 'Close 6 shares at the 26 Oct price' }).click();
    await expect(page.getByText('6 NVDA sold with pretend money, at the 26 Oct price', { exact: true })).toBeVisible();
    await expect(page.locator('[data-open-holding="NVDA"]')).toHaveCount(0);
    // The line is read again after a sale and its marks are drawn afresh, so it is measured once the new ones are up:
    // a mark on its way out has no size.
    await expect(page.getByRole('button', { name: /^Sold · 24 Nov 2026/ })).toBeVisible();
  }, SOLD),
  state('practice-no-price', NO_PRICE, 'Where it sits', async (page) => {
    await openTile(page);
    await expect(page.getByText('Lyra has no price for this share right now.', { exact: true })).toBeVisible();
  }),
];
