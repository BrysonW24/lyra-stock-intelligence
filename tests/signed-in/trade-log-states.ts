import type { Page } from '@playwright/test';
import type { LocalHolding } from '../../src/lib/local-portfolio';
import type { LocalTradeLog } from '../../src/lib/local-trades';
import { asReturningVisitor, expect } from '../e2e/support';
import { closes, DAY, GENTLE, iso, phoneFit } from './fall-states';
import { reader } from './session';

/**
 * The Trade log (trades-log-v3.html), each state in both colours at every width. The trades are a visitor's own, kept on
 * the device: three bought and still held, one sold, one undone. Real tickers, made-up figures: every price the page asks
 * for is answered here.
 */
const ago = (days: number) => iso(Date.now() - days * DAY);
/** A share's rise and fall: where its made-up closes top out, and how hard they swing. */
const SHAPES: Record<string, [high: number, hard: number]> = { NVDA: [210, 1], TXN: [205, 0.4], MSFT: [470, 0.5], UBER: [96, 0.8] };
const PLAIN: [high: number, hard: number] = [100, 0.5];
const series = (symbol: string) => {
  const [high, hard] = SHAPES[symbol] ?? PLAIN;
  return closes(GENTLE, high, hard, 1825);
};
const closeOn = (symbol: string, day: string) => {
  const { dates, closes: prices } = series(symbol);
  return prices[Math.max(0, dates.filter((date) => date <= day).length - 1)]!;
};

const HELD: LocalHolding[] = [['NVDA', 20, 640], ['MSFT', 6, 410], ['UBER', 40, 150]].map(([symbol, shares, days]) => ({
  symbol: symbol as string, quantity: shares as number, averageBuyPrice: closeOn(symbol as string, ago(days as number)), purchaseDate: ago(days as number),
}));

function trade(id: number, symbol: string, shares: number, days: number, extra: Partial<LocalTradeLog> = {}): LocalTradeLog {
  const price = closeOn(symbol, ago(days));
  const cash = Number((-shares * price).toFixed(2));
  return {
    id: `local-${id}`, symbol, side: shares > 0 ? 'buy' : 'sell', notional_value: Math.abs(cash), quantity_delta: shares, fill_price: price, cash_delta: cash, cash_moved: cash, cash_currency: 'USD',
    status: 'applied', source: 'form', currency: 'USD', traded_on: ago(days), created_at: `${ago(Math.min(days, id))}T03:00:00Z`, undone_at: null,
    holding_before: null, holding_after: HELD.find((held) => held.symbol === symbol) ?? null, ...extra,
  };
}
const TRADES = [
  trade(1, 'TXN', -5, 25),
  trade(2, 'MSFT', 10, 34, { status: 'undone', undone_at: `${ago(1)}T04:00:00Z` }),
  trade(3, 'UBER', 40, 150),
  trade(4, 'MSFT', 6, 410),
  trade(5, 'NVDA', 20, 640),
];

const kept = (trades: LocalTradeLog[], unread = false) => async (page: Page) => {
  // A visitor: the picture's own sign-in goes first, since an account is never shown a device's trades.
  await page.context().clearCookies();
  await asReturningVisitor(page);
  await page.context().addCookies([{ name: 'lyra_demo', value: '1', domain: 'localhost', path: '/' }]);
  await page.addInitScript(([held, logs]) => {
    window.localStorage.setItem('lyra.portfolio.holdings', held!);
    window.localStorage.setItem('lyra.trades.logs', logs!);
    window.localStorage.setItem('lyra.onboarding.summary', JSON.stringify({ onboarded: true, tradedBefore: 'yes', portfolioCount: 3, watchlistCount: 0, capital: { baseCurrency: 'USD', cashAvailable: 4000 } }));
  }, [JSON.stringify(trades.length ? HELD : []), JSON.stringify(trades)]);
  await page.route('**/api/ticker-lookup*', (route) => {
    const { symbol } = route.request().postDataJSON() as { symbol: string };
    return route.fulfill({ json: { valid: true, symbol, name: symbol, price: series(symbol).closes.at(-1), currency: 'USD', exchange: 'TEST', changePercent: 0.4, asOf: `${ago(1)}T20:00:00Z`, sessionDate: ago(1), source: 'Yahoo Finance' } });
  });
  // None has split. Answered here because the route takes 20 asks a minute from one address and these pictures open the
  // page faster than that: once it refused, every share was left off the line and the line never came.
  await page.route('**/api/holdings/actions', (route) => {
    const { symbols } = route.request().postDataJSON() as { symbols: string[] };
    const none = { currency: 'USD', dividends: [], splits: [], closes: {}, readAt: new Date().toISOString() };
    return route.fulfill({ json: { actions: Object.fromEntries(symbols.map((symbol) => [symbol, none])) } });
  });
  await page.route('**/api/holdings/closes', (route) => {
    const { symbols } = route.request().postDataJSON() as { symbols: string[] };
    return unread ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { closes: Object.fromEntries(symbols.map((symbol) => [symbol, series(symbol)])) } });
  });
};

const card = (page: Page) => page.getByRole('region', { name: 'Your trades' });
const ready = async (page: Page) => {
  await expect(card(page).getByText(/on your line/)).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('[data-since]').first()).toBeVisible();
};
const openRow = (page: Page) => page.getByRole('button', { name: /^BUY NVDA 20 shares/ }).click();
async function fillForm(page: Page) {
  await page.getByRole('button', { name: 'Log a trade' }).click();
  const form = page.getByRole('form', { name: 'Log a trade' });
  for (const [box, words] of [['Ticker', 'NVDA'], ['Shares', '20'], ['Price per share', '131.80']] as const) await form.getByLabel(box).fill(words);
  await expect(form.locator('[data-trade-figures]')).toBeVisible();
  return form;
}

const at = { path: '/trades', user: { id: 'visitor', email: 'visitor@example.test' }, darkToo: true };

export const TRADE_LOG_STATES = [
  {
    ...at, name: 'trade-log', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      await phoneFit(page, page.locator('main').first());
    },
  },
  {
    ...at, name: 'trade-log-mark-opened', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      await card(page).getByRole('button', { name: /^Sold · / }).click();
    },
  },
  {
    ...at, name: 'trade-log-trade-opened', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      await openRow(page);
      const box = page.getByLabel('Your reason for the NVDA trade');
      await expect(box).toBeVisible();
      await box.fill('Earnings were strong and the price had come back to where I wanted it');
      await page.locator('[data-trade="local-5"]').getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('button', { name: 'Remove reason' })).toBeVisible();
      await page.locator('[data-trade="local-5"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await phoneFit(page, page.locator('[data-trade="local-5"]'));
    },
  },
  {
    ...at, name: 'trade-log-form', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      await fillForm(page);
      await phoneFit(page, page.getByRole('dialog', { name: 'Log a trade' }));
    },
  },
  {
    ...at, name: 'trade-log-undo', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      await openRow(page);
      await page.getByRole('button', { name: 'Undo trade' }).click();
      await expect(page.getByRole('dialog', { name: 'Undo this trade?' }).getByRole('button', { name: 'Keep it' })).toBeVisible();
    },
  },
  { ...at, name: 'trade-log-empty', before: kept([]), open: async (page: Page) => expect(page.getByText('No trades logged yet.')).toBeVisible() },
  {
    // The log is read from an account, so a read that never ends is pictured on a reader's own page.
    ...at, name: 'trade-log-waiting', user: reader('alerts-reader@example.test'), stillLoading: 'Loading your trade log',
    before: async (page: Page) => {
      await page.route('**/api/trades', () => new Promise<void>(() => {}));
    },
    open: async (page: Page) => expect(page.getByText('Loading your trade log')).toBeAttached(),
  },
  {
    // The device refuses to store the trade, which is the one refusal that is about no box in the form.
    ...at, name: 'trade-log-not-saved', before: kept(TRADES),
    open: async (page: Page) => {
      await ready(page);
      const form = await fillForm(page);
      await page.evaluate(() => {
        const store = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(key: string, value: string) {
          if (key === 'lyra.trades.logs') throw new DOMException('full', 'QuotaExceededError');
          store.call(this, key, value);
        };
      });
      await form.getByRole('button', { name: 'Log trade' }).click();
      await expect(form.getByRole('alert')).toBeVisible();
      await page.getByRole('dialog', { name: 'Log a trade' }).getByRole('button', { name: 'Close' }).click();
      await expect(page.getByText('That trade did not save')).toBeVisible();
    },
  },
  { ...at, name: 'trade-log-no-prices', before: kept(TRADES, true), open: async (page: Page) => expect(card(page).getByText(/^No line is drawn/)).toBeVisible({ timeout: 45_000 }) },
];
