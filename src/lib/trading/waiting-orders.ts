/**
 * What a waiting limit buy keeps back, how many shares an amount buys at its price, and the shape the practice account
 * lists one in. The ticket works these out as the price is typed and the server works them out again when the order is
 * placed and each time the account is read, so both use this file.
 * Pure: safe in a page as well as on the server.
 */
import { commissionFor, currencyCostFor } from '@/lib/edge/costs';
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
  return cents((notional + commissionFor(notional) + currencyCostFor(notional, changes)) * perUnit);
}

/** The most whole shares whose whole cost at the limit stays inside the amount. */
export function sharesAtLimit(amount: number, limit: number, money: LimitMoney): number {
  let shares = Math.min(PAPER_BOT_MAX_SHARES, Math.floor(amount / (limit * money.perUnit)));
  while (shares > 0 && setAsideFor(shares, limit, money) > amount) shares -= 1;
  return shares;
}

/** What is wrong with a limit buy's price against the share's price now, or null when it can wait there. */
export function limitWrong(limit: number, price: number): string | null {
  if (!Number.isFinite(limit) || limit <= 0) return 'Enter a price.';
  if (limit > price) return 'This is above the price, so pick Market to buy now.';
  if (limit === price) return 'This is the price now, so pick Market to buy now.';
  // A share under a dollar is priced in parts of a cent. Refused and not rounded, so what is kept is what was typed.
  const places = limit < 1 ? 4 : 2;
  return Number(limit.toFixed(places)) === limit ? null : `Use ${places} decimal places at most.`;
}

/** A limit buy still waiting, as the practice account lists it. The shares and the price are as they were placed. */
export interface WaitingLine {
  id: string;
  symbol: string;
  quantity: number;
  limit: number;
  /** The currency its price is in. Null when Lyra cannot name it. */
  currency: 'USD' | 'AUD' | null;
  /** The practice cash it keeps back, in the account's currency. Null when Lyra has no rate for the share. */
  setAside: number | null;
  /** The last day that can fill it. */
  endsOn: string;
  /** Lyra could not read a day of its prices, or its splits, and has stopped there. */
  notChecked?: true;
}

/** A limit buy that is over. `short`: its price was reached and the practice cash did not cover it. */
export interface FinishedLine {
  id: string;
  symbol: string;
  end: 'filled' | 'ended' | 'short';
  on: string;
}

/** The practice cash that is in no share and set aside for no order. */
export const freeCash = (account: { equity: number; marketValue: number; setAside?: number }): number => account.equity - account.marketValue - (account.setAside ?? 0);
