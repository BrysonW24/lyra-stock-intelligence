/**
 * The practice account's pretend shorts, from the rows they are saved in. A short is one row of paper_trades with its
 * side on it (migration 182): `entry_` is the sale and `exit_` is the buying back. It is never a line of paper_positions,
 * which holds only shares that are held. Pure: nothing is read or saved here.
 */
import { tradingCurrency } from '@/lib/fx';
import { exchangeOf } from '@/lib/market-calendar';
import { changesMoney } from '@/lib/symbols';
import type { PaperRates } from './paper-money';
import { broughtIn, closesAt, inLaterShares, setAsideForShort, type ShortEnd, type ShortLine, type ShortSale } from './short-rules';
import type { Sided } from './trade-sides';
import { exchangeDay, type SavedBuy } from './trade-splits';

export interface ShortRow extends SavedBuy, Sided {
  id: string;
  fees: number | null;
  exit_time: string | null;
  exit_price?: number | null;
  realised_pnl: number | null;
  exit_reason?: string | null;
  risk_snapshot?: unknown;
}

/** Why a short is over, as its row says it. */
export const CLOSED_ITSELF = 'short_closed_itself';
export const BOUGHT_BACK = 'short_bought_back';

/** The sale as it was made, in the shares of its own day. */
export const saleOf = (row: ShortRow, accountCurrency: string): ShortSale => ({
  quantity: Number(row.quantity), price: Number(row.entry_price), fees: Number(row.fees ?? 0), changes: changesMoney(tradingCurrency(row.symbol), accountCurrency.toUpperCase()) === true,
});

export interface ShortFigures {
  lines: ShortLine[];
  ends: ShortEnd[];
  /** In the account's currency, over the open shorts it has a rate for. */
  made: number;
  /** What was set aside behind each, with what it has made or lost. A loss past what was set aside is not in it: that comes out of the free practice cash. */
  behind: number;
  /** All that was set aside behind them when they opened. */
  setAside: number;
  sold: number;
  /** Shares with no rate, open or over. */
  notCounted: string[];
}

const round2 = (amount: number) => Math.round(amount * 100) / 100;

/** `became`: how many shares one of a row's is on the day of its price. Null when its splits could not be read. */
export function shortFigures(rows: readonly ShortRow[], account: { currency: string; rates: PaperRates; priceOf: (symbol: string) => number; became: (row: ShortRow) => number | null }): ShortFigures {
  const figures: ShortFigures = { lines: [], ends: [], made: 0, behind: 0, setAside: 0, sold: 0, notCounted: [] };
  for (const row of rows) {
    const rate = account.rates.perUnit(row.symbol);
    const [sale, currency] = [saleOf(row, account.currency), tradingCurrency(row.symbol)];
    if (rate === null) figures.notCounted.push(row.symbol);
    if (row.exit_time) {
      const made = Number(row.realised_pnl ?? 0);
      figures.ends.push({
        id: row.id, symbol: row.symbol, on: exchangeDay(new Date(row.exit_time), exchangeOf(row.symbol)), made: rate === null ? null : round2(made * rate),
        itself: row.exit_reason === CLOSED_ITSELF, jumped: -made - setAsideForShort(sale) >= 0.005,
      });
      continue;
    }
    const became = account.became(row);
    const now = inLaterShares(sale, became ?? 1);
    // A price from after a split that could not be read is not set against what was sold before it.
    const price = became === null ? 0 : account.priceOf(row.symbol);
    const [made, setAside] = [broughtIn(now) - (price || now.price) * now.quantity, setAsideForShort(now)].map((amount) => round2(amount * (rate ?? 1))) as [number, number];
    figures.lines.push({
      id: row.id, symbol: row.symbol, quantity: Number(now.quantity.toFixed(6)), soldAt: now.price, closesAt: closesAt(now), currentPrice: price || now.price, currency, setAside, made,
      ...(price ? {} : { priceMissing: true as const }), ...(became === null ? { splitsUnread: true as const } : {}), ...(rate === null ? { notCounted: true as const } : {}),
    });
    if (rate === null) continue;
    figures.made = round2(figures.made + made);
    figures.setAside = round2(figures.setAside + setAside);
    figures.behind = round2(figures.behind + Math.max(0, setAside + made));
    figures.sold += now.price * now.quantity * rate;
  }
  figures.ends.sort((a, b) => b.on.localeCompare(a.on));
  return figures;
}

/** One saved trade, for working out the practice cash as it stood. */
export type CashRow = Pick<ShortRow, 'id' | 'symbol' | 'quantity' | 'entry_price' | 'entry_time' | 'exit_time' | 'fees' | 'realised_pnl' | 'side'>;

/** That figure as it was kept with a short when it closed. Null when it was not. */
export function keptCash(row: Pick<ShortRow, 'risk_snapshot'>): number | null {
  const kept = (row.risk_snapshot as { cash_after?: unknown } | null | undefined)?.cash_after;
  return typeof kept === 'number' ? kept : null;
}

/**
 * The practice cash once this trade had closed: what the account started with, what every trade over by then made, less
 * what the shares held then had cost and what was still set aside behind every other short. That money is another loss's
 * to use, so a loss it would have to cover has already taken the cash below nought. Two that closed at one moment are
 * taken in the order of their ids. Null with no rate for one of them, or a sale whose result is not known.
 */
export function cashAfter(closed: CashRow, rows: readonly CashRow[], startingCash: number, perUnit: (symbol: string) => number | null): number | null {
  const at = Date.parse(closed.exit_time ?? '');
  let cash = startingCash;
  for (const row of rows) {
    const [opened, ended] = [Date.parse(row.entry_time ?? ''), row.exit_time ? Date.parse(row.exit_time) : Infinity];
    const over = ended < at || (ended === at && row.id <= closed.id);
    if (!over && !(opened <= at)) continue;
    const rate = perUnit(row.symbol);
    if (rate === null || (over && row.realised_pnl === null)) return null;
    const [quantity, price] = [Number(row.quantity), Number(row.entry_price)];
    cash += (over ? Number(row.realised_pnl) : row.side === 'short' ? -setAsideForShort({ quantity, price }) : -(quantity * price + Number(row.fees ?? 0))) * rate;
  }
  return round2(cash);
}
