/**
 * A pretend short in the practice account: what it sets aside, what it loses at a price, and the day it closes itself.
 * Drawn in practice-account-orders-v3-b.html, on the ruling of 26 Dec 2026: half the sale is set aside when it opens,
 * no more is ever asked for, and it is bought back at the first price that uses that up. A jump can go past it, so the
 * loss has no limit.
 *
 * The loss is what buying back costs less what the sale brought in, with every fee in it. Prices are the share's own.
 * Pure: safe in a page as well as on the server. Nothing is saved here and the clock is passed in.
 */
import { commissionFor, currencyCostFor, PAPER_SLIPPAGE_RATE } from '@/lib/edge/costs';
import { exchangeOf, isTradingDayOn } from '@/lib/market-calendar';
import { orderDays, type DaysRead } from './order-rules';
import { PAPER_BOT_MAX_SHARES } from './paper-bot-link';
import { exchangeDay, plusDays } from './trade-splits';
import { roundedPrice, soldAt } from './waiting-orders';

/** No pretend short of a share under this: a few cents would then be a large part of its price. */
export const LEAST_SHORT_PRICE = 5;

export interface ShortSale {
  quantity: number;
  /** What each share went for. The usual 0.1% is already off it. */
  price: number;
  /** The fee to open it, and any cost of changing money. */
  fees: number;
  /** Buying it back changes money, which costs. */
  changes: boolean;
}

const cents = (amount: number) => Math.round(amount * 100) / 100;

/** The sale as the ticket would make it now. */
export function shortAt(shares: number, marketPrice: number, changes: boolean): ShortSale {
  const price = soldAt(marketPrice);
  const notional = cents(shares * price);
  return { quantity: shares, price, fees: cents(commissionFor(notional) + currencyCostFor(notional, changes)), changes };
}

/** What the sale brought in, after its fee. */
export const broughtIn = ({ quantity, price, fees }: ShortSale) => cents(cents(quantity * price) - fees);
/** Half the sale, before its fee. */
export const setAsideForShort = ({ quantity, price }: Pick<ShortSale, 'quantity' | 'price'>) => cents(cents(quantity * price) / 2);

/** What a share costs to buy back where the market is at `price`: the usual 0.1% is added, but never past the day's highest. */
export const buyBackAt = (price: number, high = Infinity) => Math.min(Math.max(roundedPrice(price * (1 + PAPER_SLIPPAGE_RATE)), price), Math.max(high, price));

/** What it has lost once every share is bought back for `each`. Under nought is a gain. */
export function lostAt(sale: ShortSale, each: number): number {
  const notional = cents(sale.quantity * each);
  return cents(notional + commissionFor(notional) + currencyCostFor(notional, sale.changes) - broughtIn(sale));
}

/** The highest market price at which the loss is no more than was set aside. It closes itself there. */
export function closesAt(sale: ShortSale): number {
  const steps = sale.price < 1 ? 10_000 : 100;
  const most = setAsideForShort(sale) + 0.001;
  let low = 0;
  // Three times the sale loses at least twice what it brought in, so the price is always under this.
  let high = Math.ceil(sale.price * 3 * steps);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (lostAt(sale, buyBackAt(middle / steps)) <= most) low = middle;
    else high = middle - 1;
  }
  return low / steps;
}

/** The most it can gain: the share falls to nought, and the fee to close is still paid. */
export const mostGained = (sale: ShortSale) => cents(-lostAt(sale, 0));

/** The same sale in the shares of a later day: 10 at US$99.90 are 100 at US$9.99 after a 10-for-1 split. */
export const inLaterShares = (sale: ShortSale, became: number): ShortSale => (became === 1 ? sale : { ...sale, quantity: sale.quantity * became, price: sale.price / became });

/** How many whole shares an amount shorts, in the account's currency, and no more than the free practice cash can back. */
export function sharesToShort(amount: number, marketPrice: number, { perUnit, changes }: { perUnit: number; changes: boolean }, cash: number): number {
  let shares = Math.min(PAPER_BOT_MAX_SHARES, Math.floor(amount / (marketPrice * perUnit)));
  while (shares > 0 && setAsideForShort(shortAt(shares, marketPrice, changes)) * perUnit - cash >= 0.005) shares -= 1;
  return shares;
}

// ---- The day it closes -----------------------------------------------------

export interface ShortClosing {
  on: string;
  /** `open`: the day opened at its closing price or past it, so it was bought back there. That is the jump. */
  at: 'open' | 'price';
  dayPrice: number;
  /** What each share cost, in the shares the days are counted in, which are today's. */
  price: number;
}

export type ShortAnswer =
  /** `checkedTo` is the last day looked at, null when none that counts has finished. */
  | { state: 'open'; checkedTo: string | null }
  | { state: 'closed'; closing: ShortClosing }
  /** 'splits': the share's splits. A day: that day's prices, and nothing after it was looked at. */
  | { state: 'unread'; what: 'splits' | { day: string } };

/**
 * What became of a short by `now`. `sale` is as it was made, and `became` is how many shares one of them is today, or
 * null when its splits could not be read. The first day counted is the first whole trading day after it opened, or the
 * one after `checkedTo`, a day an earlier visit had looked at.
 */
export function workOutShort(short: { symbol: string; openedAt: string; sale: ShortSale; checkedTo?: string | null }, read: DaysRead, became: number | null, now: Date): ShortAnswer {
  if (became === null || !(became > 0)) return { state: 'unread', what: 'splits' };
  const exchange = exchangeOf(short.symbol);
  const closes = closesAt(inLaterShares(short.sale, became));
  const finished = read.lastDayFinished ? read.days : read.days.slice(0, -1);
  const ranges = new Map(finished.map((day) => [day.date, day.range]));
  const today = exchangeDay(now, exchange);
  let checkedTo = short.checkedTo ?? null;
  const { firstDay } = orderDays(short.symbol, short.openedAt);

  for (let on = checkedTo && checkedTo >= firstDay ? plusDays(checkedTo, 1) : firstDay; on <= today; on = plusDays(on, 1)) {
    const day = ranges.get(on);
    // Today's prices are not due until it has closed. A day the exchange was shut has none.
    if (day === undefined && (on === today || !isTradingDayOn(on, exchange))) continue;
    if (!day) return { state: 'unread', what: { day: on } };
    if (day.open >= closes) return { state: 'closed', closing: { on, at: 'open', dayPrice: day.open, price: buyBackAt(day.open, day.high) } };
    if (day.high >= closes) return { state: 'closed', closing: { on, at: 'price', dayPrice: closes, price: buyBackAt(closes, day.high) } };
    checkedTo = on;
  }
  return { state: 'open', checkedTo };
}

// ---- As the practice account lists them ------------------------------------

/** A pretend short still open. Shares and their prices are in today's shares and the share's own currency. */
export interface ShortLine {
  id: string;
  symbol: string;
  quantity: number;
  soldAt: number;
  closesAt: number;
  /** The last price. The sale's own where there is none. */
  currentPrice: number;
  priceMissing?: true;
  /** Set with `priceMissing`: there is a price, and the share's splits since the sale could not be read. */
  splitsUnread?: true;
  currency: 'USD' | 'AUD' | null;
  /** The trading day its price is from, when the shares on the page are not all priced on one day. */
  priceDay?: string;
  /** In the account's currency. In the share's own with `notCounted`. */
  setAside: number;
  /** What it has made or lost at that price. The fee to buy it back is not in it yet, as with a share held. */
  made: number;
  notCounted?: true;
  /** Lyra could not read a day of its prices, or its splits, so it cannot tell if this one has closed. */
  notChecked?: true;
}

/** A pretend short that is over. `made` is in the account's currency, or null with no rate for the share's. */
export interface ShortEnd {
  id: string;
  symbol: string;
  on: string;
  made: number | null;
  /** It closed itself. False: the person bought it back. */
  itself: boolean;
  /** It lost more than was set aside, which only a jump can do. */
  jumped: boolean;
}

/** The account before the one in use, kept when the person started again. */
export interface LastAccount {
  endedOn: string;
  /** What it was worth once everything in it had closed, in its own currency. */
  worth: number;
  currency: string;
  /** What its losing shorts lost, and the shares they were in. */
  lost: { amount: number; symbols: string[] } | null;
  /** The short that lost the most, whose own screen says what happened. */
  shortId: string | null;
}

/** What the losing shorts lost between them, in the account's currency. */
export function lostOnShorts(shorts: ReadonlyArray<{ symbol: string; made: number | null }>): LastAccount['lost'] {
  const losing = shorts.filter((short) => (short.made ?? 0) < 0);
  return losing.length ? { amount: cents(losing.reduce((sum, short) => sum - short.made!, 0)), symbols: losing.map((short) => short.symbol) } : null;
}

/** "Lost US$1,211.40 on NFLX", "Lost US$1,231.40 on 2 shorts". The loss is always said, whatever the account ended at. */
export const lostWords = ({ amount, symbols }: NonNullable<LastAccount['lost']>, money: (amount: number) => string) =>
  `Lost ${money(amount)} on ${symbols.length === 1 ? symbols[0] : `${symbols.length} shorts`}`;
