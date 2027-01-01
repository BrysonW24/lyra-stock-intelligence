/**
 * The practice account as one line (practice-paper-bot-b-v3.html): what it had made or lost at each day's close since the
 * first pretend trade, with a mark on each buy and sale. Worked out from the saved trades and the shares' own daily
 * closes, because the account itself is only saved when a trade is made. A day that cannot be worked out is never
 * guessed: there is then no line, and the page says why.
 * Pure: the page and the server both use it. `account-line-read.ts` reads what it needs.
 */
import type { ChartPin } from '@/components/ScreenKitCharts';
import { exchangeOf } from '@/lib/market-calendar';
import { moneyNamed } from '@/lib/money-named';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { nameList } from '@/lib/portfolio-first-card';
import { dayBefore } from '@/lib/portfolio-lines';
import { dayWords } from '@/lib/track-record';
import { exchangeDay, lastTradingDay } from './trade-splits';

/** One saved buy, and its sale once it has one. Prices and fees are in the share's own currency. */
export interface LineTrade {
  symbol: string;
  /** Null when Lyra cannot name it. */
  currency: 'USD' | 'AUD' | null;
  /** Shares and the price paid for one, as they were on the day of the buy. */
  quantity: number;
  price: number;
  fees: number;
  boughtAt: string;
  /** How many shares one of them is today: 10 after a 10-for-1 split. The daily closes are in today's shares. */
  became: number;
  /** A pretend short: `boughtAt`, `price` and `fees` are its sale, and `sold` is when it was bought back. */
  short?: true;
  sold: { at: string; price: number | null; made: number; /** Null when a split leaves it unclear. */ quantity: number | null } | null;
}

/** What the account had made at each day's close, in its own currency, oldest first. Nought is the money it started with. */
export interface AccountLine {
  dates: string[];
  change: number[];
}

/** A buy or a sale for a mark. The shares of one name bought on one day are one fill, and have no price when they had two. */
export interface LineFill {
  kind: 'buy' | 'sell';
  symbol: string;
  currency: LineTrade['currency'];
  day: string;
  quantity: number | null;
  price: number | null;
}

/** The closes of a share still held, from the day it was first bought, and each buy of it, all in today's shares. */
export interface HeldLine extends IndexSeries {
  buys: Array<{ day: string; quantity: number; price: number }>;
}

/** Why there is no line. `none`: nothing to draw yet, or nobody signed in. `new`: under two days of closes. */
export type NoLine = 'none' | 'new' | 'many' | 'prices' | 'splits' | 'rates';
export interface AccountLineReply {
  line: AccountLine | null;
  why?: NoLine;
  /** The shares that could not be read. */
  names?: string[];
  fills: LineFill[];
  held: Record<string, HeldLine>;
}

const cents = (amount: number) => Math.round(amount * 100) / 100;

/** The session a trade counts from: its own day on that exchange, or the last one before a weekend or a holiday. */
export function sessionOf(at: string, symbol: string): string {
  const exchange = exchangeOf(symbol);
  return lastTradingDay(exchangeDay(new Date(at), exchange), exchange);
}

/** Closes that stopped this long before the day they are needed for do not reach it. A long weekend is shorter. */
const NEAR_DAYS = 10;

/** Whether these closes cover a trade: from its buy to its sale, or to `today` while it is held. */
export function covers(series: IndexSeries, trade: Pick<LineTrade, 'symbol' | 'boughtAt'> & { soldAt: string | null }, today: string): boolean {
  const first = series.dates[0];
  const last = series.dates[series.dates.length - 1];
  if (!first || !last || first > sessionOf(trade.boughtAt, trade.symbol)) return false;
  return last >= dayBefore(trade.soldAt ? sessionOf(trade.soldAt, trade.symbol) : today, { days: NEAR_DAYS });
}

/**
 * A share still held counts at that day's close, less what was paid and the fees; one that was sold counts at what its
 * sale made, from the day it was sold. That is how the account's own total is worked out, at today's exchange rate on
 * every day, so the two end on one figure. Null with under two days to draw. Every trade must be covered by its closes.
 */
export function accountLine(trades: LineTrade[], closes: Record<string, IndexSeries>, perUnit: (symbol: string) => number): AccountLine | null {
  const placed = trades.map((trade) => ({
    ...trade,
    from: sessionOf(trade.boughtAt, trade.symbol),
    to: trade.sold ? sessionOf(trade.sold.at, trade.symbol) : null,
    series: closes[trade.symbol]!,
    rate: perUnit(trade.symbol),
    at: 0,
  }));
  if (placed.length === 0) return null;
  const first = placed.reduce((least, { from }) => (from < least ? from : least), placed[0]!.from);
  const dates = [...new Set(placed.flatMap(({ series }) => series.dates.filter((day) => day >= first)))].sort();
  if (dates.length < 2) return null;
  const change = dates.map((day) => {
    let sum = 0;
    for (const trade of placed) {
      if (day < trade.from) continue;
      if (trade.sold && trade.to !== null && day >= trade.to) {
        sum += trade.sold.made * trade.rate;
        continue;
      }
      // Two exchanges close on different days, so a share with no close that day stands at its last one.
      while (trade.at + 1 < trade.series.dates.length && trade.series.dates[trade.at + 1]! <= day) trade.at += 1;
      const moved = trade.series.closes[trade.at]! * trade.quantity * trade.became - trade.price * trade.quantity;
      sum += ((trade.short ? -moved : moved) - trade.fees) * trade.rate;
    }
    return cents(sum);
  });
  return { dates, change };
}

/** One fill for the shares of a name bought, or sold, on a day. */
export function fillsOf(trades: LineTrade[]): LineFill[] {
  const fills = new Map<string, LineFill>();
  const add = (fill: LineFill) => {
    const key = `${fill.kind}|${fill.symbol}|${fill.day}`;
    const known = fills.get(key);
    fills.set(key, known ? { ...known, quantity: known.quantity === null || fill.quantity === null ? null : known.quantity + fill.quantity, price: known.price === fill.price ? fill.price : null } : fill);
  };
  for (const { symbol, currency, quantity, price, boughtAt, sold, short } of trades) {
    // A short is sold first and bought back after.
    add({ kind: short ? 'sell' : 'buy', symbol, currency, day: sessionOf(boughtAt, symbol), quantity, price });
    if (sold) add({ kind: short ? 'buy' : 'sell', symbol, currency, day: sessionOf(sold.at, symbol), quantity: sold.quantity, price: sold.price });
  }
  return [...fills.values()].sort((a, b) => a.day.localeCompare(b.day) || a.symbol.localeCompare(b.symbol));
}

/**
 * The line as the page shows it, ending on the worth printed over it. The page's prices are the scan's, which can be a
 * session behind or an hour ahead of the daily closes, so the line stops at the day they are from (`day`, null when no
 * share is held or shorted) and its last point is the page's own figure.
 */
export function endOnWorth(line: AccountLine, gain: number, day: string | null): AccountLine {
  const kept = day === null ? line.dates.length : line.dates.filter((date) => date <= day).length;
  if (kept === 0) return { dates: [], change: [] };
  const dates = line.dates.slice(0, kept);
  const change = line.change.slice(0, kept);
  if (day !== null && dates[kept - 1]! < day) return { dates: [...dates, day], change: [...change, cents(gain)] };
  change[kept - 1] = cents(gain);
  return { dates, change };
}

export type AccountSpan = '1W' | '1M' | 'All';
const BACK = { '1W': { days: 7 }, '1M': { months: 1 } } as const;
const startOf = (line: AccountLine, span: keyof typeof BACK) => dayBefore(line.dates[line.dates.length - 1]!, BACK[span]);

/** The periods an account is old enough for. One a week old has only its whole time. */
export function spansOf(line: AccountLine): AccountSpan[] {
  if (line.dates.length < 2) return ['All'];
  return [...(['1W', '1M'] as const).filter((span) => line.dates[0]! < startOf(line, span)), 'All'];
}

/** The part of the line a period covers, from the last day on or before its start. */
export function inSpan(line: AccountLine, span: AccountSpan): AccountLine {
  if (span === 'All' || line.dates.length < 2) return line;
  const start = startOf(line, span);
  const from = line.dates.findIndex((day) => day > start) - 1;
  return from <= 0 ? line : { dates: line.dates.slice(from), change: line.change.slice(from) };
}

/** A mark's press area is 44px and the plot is about 206px wide on the narrowest phone: nearer than this, one press would open the wrong mark. */
const TOO_CLOSE = 44 / 206;
const NAMED = 3;

/** "35 NVDA at US$176.90", or the names alone when more than one was traded that day. */
function fillWords(fills: LineFill[]): string {
  const [only] = fills;
  if (fills.length === 1 && only) {
    const shares = only.quantity === null ? only.symbol : `${only.quantity.toLocaleString('en-AU')} ${only.symbol}`;
    return only.price === null ? shares : `${shares} at ${moneyNamed(only.price, only.currency ?? 'unknown')}`;
  }
  const names = [...new Set(fills.map(({ symbol }) => symbol))];
  return names.length > NAMED ? `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more` : nameList(names);
}

/**
 * The marks on the line, in date order: one for the buys of a day and one for its sales. `crowded` counts those with no
 * room beside a newer one. A trade made since the page's last price sits on the line's last day.
 */
export function lineMarks(fills: LineFill[], line: AccountLine): { pins: ChartPin[]; crowded: number } {
  const { dates } = line;
  if (dates.length < 2) return { pins: [], crowded: 0 };
  const days = new Map<string, LineFill[]>();
  for (const fill of fills) {
    if (fill.day < dates[0]!) continue;
    const key = `${fill.kind}|${fill.day}`;
    days.set(key, [...(days.get(key) ?? []), fill]);
  }
  const marks = [...days.values()].map((together) => {
    const { kind, day } = together[0]!;
    return { kind, day, at: dates.filter((date) => date <= day).length - 1, title: `${kind === 'buy' ? 'Bought' : 'Sold'} · ${dayWords(day)}`, detail: fillWords(together) };
  }).sort((a, b) => b.day.localeCompare(a.day));
  const drawn: typeof marks = [];
  for (const mark of marks) {
    if (drawn.every((other) => Math.abs(mark.at - other.at) / (dates.length - 1) >= TOO_CLOSE)) drawn.push(mark);
  }
  return {
    pins: drawn.sort((a, b) => a.at - b.at).map(({ kind, at, title, detail }): ChartPin => ({ kind, at, title, detail })),
    crowded: marks.length - drawn.length,
  };
}
