import type { Page } from '@playwright/test';
import type { Account } from '../../src/components/paper-bot/paper-bot-types';
import { expect } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

/** The practice account (practice-account-orders-v3.html, frames 1, 3 and 21) on made-up figures. Shorts are not built yet. */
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
  ...HELD, positions: [{ ...HELD.positions[0]!, oldPriceDay: '2026-10-26' }, HELD.positions[1]!],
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

/** Opens NVDA's row, as a reader does before closing it. */
const openRow = (page: Page) => page.locator('summary').filter({ hasText: 'NVDA' }).first().click();
const askToClose = async (page: Page) => {
  await openRow(page);
  await page.getByRole('button', { name: 'Close practice trade in NVDA' }).click();
  await expect(page.getByRole('button', { name: 'Close 6 shares at the 26 Oct price' })).toBeVisible();
};

const state = (name: string, account: Account, ready: string, next?: (page: Page) => Promise<void>, afterSale?: Account) => ({
  name, path: '/paper-bot', user: reader('missed-reader@example.test'), darkToo: true,
  before: async (page: Page) => {
    // Kept for this one page: the account a pretend sale leaves is read only after that sale is sent.
    let sold = false;
    await page.route('**/api/trading/paper-account', (route) => route.fulfill({ json: sold && afterSale ? afterSale : account }));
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
  state('practice-account', HELD, 'Where it sits'),
  state('practice-account-waiting', WAITING, 'Pretend orders waiting'),
  state('practice-account-new', EMPTY, 'Nothing bought yet'),
  state('practice-sell-old-price', OLD_PRICE, 'Where it sits', askToClose),
  state('practice-sold-old-price', OLD_PRICE, 'Where it sits', async (page) => {
    await askToClose(page);
    await page.getByRole('button', { name: 'Close 6 shares at the 26 Oct price' }).click();
    await expect(page.getByText('6 NVDA sold with pretend money, at the 26 Oct price', { exact: true })).toBeVisible();
    await expect(page.locator('summary').filter({ hasText: 'NVDA' })).toHaveCount(0);
  }, SOLD),
  state('practice-no-price', NO_PRICE, 'Where it sits', async (page) => {
    await openRow(page);
    await expect(page.getByText('Lyra has no price for this share right now.', { exact: true })).toBeVisible();
  }),
];
