/**
 * What a waiting limit buy keeps back, how many shares an amount buys at its price, the prices a sale can wait at, and
 * the shape the practice account lists an order in. The ticket works these out as the price is typed and the server works
 * them out again when the order is placed and each time the account is read, so both use this file.
 * Pure: safe in a page as well as on the server.
 */
import { practiceCurrencyCost } from './practice-decimal';
import { commissionFor, PAPER_SLIPPAGE_RATE } from '@/lib/edge/costs';
import type { NextOpen } from './order-rules';
import { PAPER_BOT_MAX_SHARES } from './paper-bot-link';

export interface LimitMoney {
  /** The account's currency for one unit of the share's own. */
  perUnit: number;
  /** Buying it changes money, which costs. */
  changes: boolean;
}

/** The most orders one practice account can have waiting. Each one's prices are read again on every visit. */
export const MOST_WAITING = 20;

const cents = (amount: number) => Math.round(amount * 100) / 100;

/** The most these shares can cost, with the fee and any currency cost, in the account's currency: a limit never pays more than its price. */
export function setAsideFor(shares: number, limit: number, { perUnit, changes }: LimitMoney): number {
  const notional = cents(shares * limit);
  return cents((notional + commissionFor(notional) + practiceCurrencyCost(notional, changes)) * perUnit);
}

/** About what a share costs at the next open, from its price now: the usual 0.1% goes on, as it does when the buy is saved. */
export const aboutAtOpen = (price: number): number => cents(price * (1 + PAPER_SLIPPAGE_RATE));

/** The most whole shares whose whole cost at the limit stays inside the amount. */
export function sharesAtLimit(amount: number, limit: number, money: LimitMoney): number {
  let shares = Math.min(PAPER_BOT_MAX_SHARES, Math.floor(amount / (limit * money.perUnit)));
  while (shares > 0 && setAsideFor(shares, limit, money) > amount) shares -= 1;
  return shares;
}

const isPrice = (price: number) => Number.isFinite(price) && price > 0;

/** A share under a dollar is priced in parts of a cent. Refused and not rounded, so what is kept is what was typed. */
function tooFine(price: number): string | null {
  const places = price < 1 ? 4 : 2;
  return Number(price.toFixed(places)) === price ? null : `Use ${places} decimal places at most.`;
}

/** What is wrong with a limit buy's price against the share's price now, or null when it can wait there. */
export function limitWrong(limit: number, price: number): string | null {
  if (!isPrice(limit)) return 'Enter a price.';
  if (limit > price) return 'This is above the price, so pick Market instead.';
  if (limit === price) return 'This is the price now, so pick Market instead.';
  return tooFine(limit);
}

// ---- Selling ---------------------------------------------------------------

/** The orders that wait to sell, named as paper_orders names them. */
export const SELL_KINDS = ['limit', 'stop', 'stop_limit'] as const;
export type SellKind = (typeof SELL_KINDS)[number];
/** The prices each needs, as they were typed. */
export interface SellPrices {
  stop?: number;
  limit?: number;
}
export const usesStop = (kind: SellKind) => kind !== 'limit';
export const usesLimit = (kind: SellKind) => kind !== 'stop';

/** What is wrong with each price of a sale against the share's price now. Empty when it can wait there. */
export function sellWrong(kind: SellKind, { stop, limit }: SellPrices, price: number): { stop?: string; limit?: string } {
  const stopSaid = !usesStop(kind) ? null
    : stop === undefined || !isPrice(stop) ? 'Enter a price.'
    : stop > price ? 'This is above the price, and a stop goes below it.'
    : stop === price ? 'This is the price now, and a stop goes below it.'
    : tooFine(stop);
  const limitSaid = !usesLimit(kind) ? null
    : limit === undefined || !isPrice(limit) ? 'Enter a price.'
    : kind === 'stop_limit' ? (stop !== undefined && limit > stop ? 'Your limit goes at your stop or below it.' : tooFine(limit))
    : limit < price ? 'This is below the price, so pick Market instead.'
    : limit === price ? 'This is the price now, so pick Market instead.'
    : tooFine(limit);
  return { ...(stopSaid ? { stop: stopSaid } : {}), ...(limitSaid ? { limit: limitSaid } : {}) };
}

/** Cents, or a hundredth of a cent for a share under a dollar, where a cent is a large part of the price. */
export const roundedPrice = (price: number) => Number(price.toFixed(price < 1 ? 4 : 2));

/** What a share sells for where the market is at `price`: the usual 0.1% comes off. */
export const soldAt = (price: number) => roundedPrice(price * (1 - PAPER_SLIPPAGE_RATE));

/** An order still waiting, as the practice account lists it. The shares and the prices are as they were placed. */
export interface WaitingLine {
  id: string;
  symbol: string;
  quantity: number;
  /** A practice buy that waits for the market to open, and when that is. Its `setAside` is about what it will cost. */
  opens?: NextOpen;
  /** The company's name, for a buy that waits for the open. */
  company?: string;
  /** The most a buy pays, or the least a sale takes. Null for a stop and a buy at the open, which have none. */
  limit: number | null;
  /** How it sells. Absent for a limit buy. */
  sells?: SellKind;
  /** Where a stop or a stop-limit starts to sell. */
  stop?: number;
  /** The currency its price is in. Null when Lyra cannot name it. */
  currency: 'USD' | 'AUD' | null;
  /** The practice cash it keeps back, in the account's currency: none for a sale. Null when Lyra has no rate for the share. */
  setAside: number | null;
  /** The last day that can fill it. */
  endsOn: string;
  /** Lyra could not read a day of its prices, or its splits, and has stopped there. */
  notChecked?: true;
}

/** An order that is over. `short`: a buy's price was reached and the practice cash did not cover it. */
export interface FinishedLine {
  id: string;
  symbol: string;
  end: 'filled' | 'ended' | 'short';
  on: string;
  /** It was to be bought at the open. */
  opens?: true;
  /** How it sold. Absent for a limit buy. */
  sells?: SellKind;
  /** A stop that ended on shares still held. It is listed, opened or not, until a new one is set or they are sold. */
  stays?: true;
}

/** The practice cash that is in no share, set aside for no order and behind no short. */
export const freeCash = (account: { equity: number; marketValue: number; setAside?: number; behindShorts?: number }): number => account.equity - account.marketValue - (account.setAside ?? 0) - (account.behindShorts ?? 0);
