/**
 * Paper account - where the bot's simulated fills LIVE so they can be viewed and analysed. Each
 * approved+filled paper order accrues into a position (averaged on adds, reduced on sells); the
 * summary marks positions to the latest scan price so you can see simulated P/L, win signal, and a
 * growing track record. This is the account on a site with no accounts: it works on the book the
 * reader's own browser sent (device-book.ts) and keeps nothing here. A signed-in reader's is in
 * Supabase (paper-account-repo.ts).
 *
 * This is the "why" of the paper bot: practise the exact AI-explained, risk-gated, deterministic
 * pipeline with pretend money + real prices, building an auditable track record before any real money.
 */
import { markPrice, markSessions, oldPriceDay, type MarkSession } from '@/lib/mark-price';
import { priceDayOf } from '@/lib/price-as-of';
import { getDashboardData } from '@/lib/data';
import { DEFAULT_PAPER_STARTING_CASH } from '@/lib/edge/costs';
import { tradingCurrency } from '@/lib/fx';
import { exchangeOf } from '@/lib/market-calendar';
import { deviceBook, DEVICE_CURRENCY, type DeviceBook } from './device-book';
import { maybeFlagPositionMove, DEMO_OWNER } from './notifications-store';
import { currencyCostOn, paperRates } from './paper-money';
import type { LastAccount, ShortEnd, ShortLine } from './short-rules';
import { siteHasAccounts } from './site-accounts';
import { buyBecame, exchangeDay, heldInLaterShares, type SavedBuy, type SplitsOf } from './trade-splits';
import { readTradeSplits } from './trade-splits-read';
import type { FinishedLine, WaitingLine } from './waiting-orders';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Starting paper cash for the in-memory (demo) account. Defaults to a realistic small-account
// balance, NOT a $100k fantasy - a beginner should practise the position sizes they can actually
// take. setPaperStartingCash lets a caller align it to the user's real cash on file.
let STARTING_PAPER_CASH = DEFAULT_PAPER_STARTING_CASH;

/** Align the demo paper account's starting balance to the user's real available cash. */
export function setPaperStartingCash(cash: number): void {
  if (Number.isFinite(cash) && cash > 0) STARTING_PAPER_CASH = round2(cash);
}

const MAX_POINTS = 120;
/** Sales kept whole. Of an older one only what it made is kept, so every total still counts it. */
const MOST_CLOSED = 300;

/** The account's value over time, a point each time it is marked at a new value. Nothing is drawn before the first trade. */
function snapshotEquity({ line, fills }: DeviceBook, equity: number): void {
  if (fills === 0 || line[0]?.equity === equity) return;
  const t = new Date().toISOString();
  if (line.length === 0) line.push({ t, equity: STARTING_PAPER_CASH });
  line.unshift({ t, equity });
  if (line.length > MAX_POINTS) line.length = MAX_POINTS;
}

export interface PaperPosition {
  symbol: string;
  quantity: number;
  avgEntryPrice: number;
  totalFees: number;
  openedAt: string;
}

export interface RecordedFill {
  symbol: string;
  side: string;
  quantity: number;
  fillPrice: number;
  simulatedFee: number;
  /** The trading day the price is from, where it is known. */
  priceDay?: string | null;
}

type BookPosition = DeviceBook['positions'][number];

/** The buys a position is made of. One from before they were kept apart stands as a single buy on the day it was opened. */
const buysOf = (p: BookPosition): NonNullable<BookPosition['buys']> => p.buys ?? [{ quantity: p.quantity, price: p.avgEntryPrice, at: p.openedAt }];

/** One more buy. Two at a price from the same day split alike, so they are kept as one and the book stays small. */
function withBuy(p: BookPosition, buy: { quantity: number; price: number; at: string; priceDay?: string }): NonNullable<BookPosition['buys']> {
  const buys = buysOf(p);
  const same = buy.priceDay ? buys.find((each) => each.priceDay === buy.priceDay) : undefined;
  if (!same) return [...buys, buy];
  const quantity = same.quantity + buy.quantity;
  return buys.map((each) => (each === same ? { ...same, quantity, price: (same.price * same.quantity + buy.price * buy.quantity) / quantity } : each));
}

const savedBuys = (p: BookPosition): SavedBuy[] =>
  buysOf(p).map((buy) => ({ symbol: p.symbol, quantity: buy.quantity, entry_price: buy.price, entry_time: buy.at, price_day: buy.priceDay }));

export interface ClosedTrade {
  symbol: string;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  realisedPnl: number;
  openedAt: string;
  closedAt: string;
}
/**
 * Close a position at the exit price (full close). Computes realised P/L net of entry + exit fees,
 * records a closed round-trip trade, and removes the position. Returns the closed trade, or null when
 * there is nothing to close. `held`: the holding in the shares of the exit
 * price's day, as the account reads it, for a share that has split since the buy. Without it, as it was bought.
 */
export function closePaperPosition(symbol: string, exitPrice: number, exitFee: number, held?: { quantity: number; avgEntryPrice: number }): ClosedTrade | null {
  const book = deviceBook();
  const key = symbol.toUpperCase();
  const p = book?.positions.find((position) => position.symbol === key);
  if (!book || !p || p.quantity <= 0) return null;
  const { quantity, avgEntryPrice } = held ?? p;
  const gross = (exitPrice - avgEntryPrice) * quantity;
  const realised = round2(gross - p.totalFees - exitFee);
  const trade: ClosedTrade = {
    symbol: p.symbol,
    quantity,
    entryPrice: round2(avgEntryPrice),
    exitPrice: round2(exitPrice),
    realisedPnl: realised,
    openedAt: p.openedAt,
    closedAt: new Date().toISOString(),
  };
  book.closed.unshift(trade);
  book.older.push(...book.closed.splice(MOST_CLOSED).map(({ symbol: sold, realisedPnl }) => ({ symbol: sold, realisedPnl })));
  book.positions = book.positions.filter((position) => position !== p);
  book.fills += 1;
  return trade;
}

export interface TradeAnalytics {
  realisedPnl: number;
  closedTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
}

/** Win rate / expectancy / avg win-loss from an array of realised P/L values (pure, reusable). */
export function computeTradeAnalytics(realisedPnls: number[]): TradeAnalytics {
  const closedTrades = realisedPnls.length;
  const wins = realisedPnls.filter((p) => p > 0);
  const losses = realisedPnls.filter((p) => p < 0);
  const realisedPnl = round2(realisedPnls.reduce((a, b) => a + b, 0));
  const avgWin = wins.length ? round2(wins.reduce((a, b) => a + b, 0) / wins.length) : 0;
  const avgLoss = losses.length ? round2(Math.abs(losses.reduce((a, b) => a + b, 0)) / losses.length) : 0;
  const winRate = closedTrades ? round2((wins.length / closedTrades) * 100) : 0;
  // Per closed trade, including scratches as zero. Rounded win rate and averages are display values.
  const expectancy = closedTrades ? round2(realisedPnls.reduce((a, b) => a + b, 0) / closedTrades) : 0;
  return { realisedPnl, closedTrades, wins: wins.length, losses: losses.length, winRate, avgWin, avgLoss, expectancy };
}

/** Accrue a simulated fill into the paper account. Buys open/average; sells reduce/close. */
export function recordPaperFill(fill: RecordedFill): void {
  const book = deviceBook();
  if (!book) {
    // With accounts there is nothing to keep here. Without, a fill nobody can keep must never be told as made.
    if (siteHasAccounts()) return;
    throw new Error('A practice trade needs the book it is kept in.');
  }
  book.fills += 1;
  const key = fill.symbol.toUpperCase();
  const existing = book.positions.find((position) => position.symbol === key);
  const at = new Date().toISOString();
  const buy = { quantity: fill.quantity, price: fill.fillPrice, at, ...(fill.priceDay ? { priceDay: fill.priceDay } : {}) };
  if (fill.side === 'buy') {
    if (existing) {
      const totalQty = existing.quantity + fill.quantity;
      const avg = (existing.avgEntryPrice * existing.quantity + fill.fillPrice * fill.quantity) / totalQty;
      Object.assign(existing, { quantity: totalQty, avgEntryPrice: round2(avg), totalFees: round2(existing.totalFees + fill.simulatedFee), buys: withBuy(existing, buy) });
    } else {
      book.positions.push({ symbol: key, quantity: fill.quantity, avgEntryPrice: fill.fillPrice, totalFees: fill.simulatedFee, openedAt: at, buys: [buy] });
    }
  } else if (existing) {
    const remaining = existing.quantity - fill.quantity;
    if (remaining <= 0) book.positions = book.positions.filter((position) => position !== existing);
    else {
      const part = remaining / existing.quantity;
      const buys = buysOf(existing).map((each) => ({ ...each, quantity: each.quantity * part }));
      Object.assign(existing, { quantity: remaining, totalFees: round2(existing.totalFees + fill.simulatedFee), buys });
    }
  }
}

export interface PaperAccountSummary {
  positions: Array<PaperPosition & { currentPrice: number; marketValue: number; unrealisedPnl: number; unrealisedPnlPct: number; priceMissing?: boolean;
    /** Set with `priceMissing`: there is a price, and the share's splits since the buy could not be read, so it cannot be set against what was paid. */
    splitsUnread?: boolean;
    /** The currency its two prices are in. Null when Lyra cannot name it. The value and profit are in the account's. */
    currency?: 'USD' | 'AUD' | null;
    /** No rate into the account's currency: listed, its value and profit are in its own currency, and no total holds it. */
    notCounted?: boolean;
    /** Bought before practice trades paid the currency cost, so that part of its profit has none in it. */
    beforeCurrencyCost?: 'all' | 'some';
    /** What selling it all would cost in changing money, in the share's own currency. Absent when nothing. */
    saleCurrencyCost?: number;
    /** The trading day its price is from, when that is more than a session behind: a sale then says the day. */
    oldPriceDay?: string;
    /** The trading day its price is from, when the shares held on its exchange are not all priced on one day. */
    priceDay?: string }>;
  totalInvested: number;
  marketValue: number;
  unrealisedPnl: number;
  unrealisedPnlPct: number;
  openPositions: number;
  fillCount: number;
  startingEquity: number;
  equity: number;
  equityCurve: number[];
  /** When the last point of that line was saved. A point is saved only on a trade, so it can be weeks old. Absent when not known. */
  equityTo?: string;
  // Realised performance from closed round-trip trades.
  realisedPnl: number;
  closedTrades: number;
  /** How many of them made money, and how many lost it: a trade that came out even is neither. Absent in an older reply. */
  wins?: number;
  losses?: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  /** How many closed trades hold shares bought before practice trades paid the currency cost. */
  closedBeforeCurrencyCost?: number;
  // 'persisted' = durable per-user Supabase data; 'demo' = in-memory session (no auth / not configured).
  dataSource: 'persisted' | 'demo';
  /** The currency every total here is in. Absent for a session with no account of its own. */
  currency?: string;
  /** The rates shares were turned into it at, each with its trading day. */
  rates?: Array<{ rate: number; from: string; to: string; session: string }>;
  /** Shares, held or sold, that no total here holds because Lyra had no rate for them, or does not know what a sale of them made. */
  notCounted?: string[];
  /** Those of `notCounted` sold with share splits that could not be read, so what the sale made is not known. */
  splitsUnread?: string[];
  /**
   * Set when a site with accounts reads the account for nobody. The empty account is then nobody's,
   * and a fill made now is saved nowhere: the page says so before the reader approves one.
   */
  signedOut?: true;
  /** Signed in, with no account yet and no currency saved to open one in: the page asks for it. */
  needsCurrency?: true;
  /** The session the positions' prices are from, one for each exchange. Absent when none is priced. */
  priceSessions?: MarkSession[];
  /** A practice buy waits for the market to open here (migration 178). Only the practice account's own page asks. */
  buysWait?: true;
  /** Orders still waiting, oldest first, and the practice cash they keep back. Absent when there are none. */
  waiting?: WaitingLine[];
  setAside?: number;
  /** With no trade and nothing waiting: an order was placed before, so what the account starts with is fixed. Left out as well when that could not be read. */
  ordered?: true;
  /** Limit buys that were bought or ended in the last month, newest first. Only the practice account's own page asks for them. */
  finished?: FinishedLine[];
  /** Which orders are over could not be read, so none are listed. That is not the same as none. */
  finishedNotRead?: true;
  /** Pretend shorts still open. Absent when there are none. */
  shorts?: ShortLine[];
  /** What is set aside behind them, with what they have made or lost so far. A loss past what was set aside comes out of the free cash instead. */
  behindShorts?: number;
  /** Shorts that are over, newest first. */
  closedShorts?: ShortEnd[];
  /**
   * The practice cash now, less what is set aside behind open shorts, set only once a short whose price jumped has taken it below nought. Nothing new can be bought
   * or shorted from then until they start again, even when selling a share has brought it back over.
   */
  belowNought?: number;
  /** Whether one did could not be told, so nothing new can be bought or shorted until it can. */
  standingUnread?: true;
  /** The database can keep a short (migration 182). Without it none is offered. */
  shortsKept?: true;
  /** They have started again, so there is an account before this one. */
  startedAgain?: true;
  /** That account. Only the practice account's own page asks for it. */
  last?: LastAccount;
}

/**
 * The account with the session its priced positions were marked at, so the screen can say which close, and on each
 * position whose price is old the day it is from, so a sale can say which day's price it would be at. Where the prices
 * on an exchange are not all from one day, each position carries its own.
 */
export function withPriceSessions(summary: PaperAccountSummary, data: Parameters<typeof markSessions>[0], now?: Date): PaperAccountSummary {
  const sessions = markSessions(data, [...summary.positions, ...(summary.shorts ?? [])].filter((position) => !position.priceMissing).map((position) => position.symbol), now);
  const positions = summary.positions.map((position) => {
    const signal = position.priceMissing || data.unavailable ? undefined : data.signals.find((one) => one.symbol === position.symbol);
    const day = signal ? oldPriceDay(signal, now) : null;
    // One old price among several: without its own day, no other share on the page could say which close it is at.
    const own = signal && sessions.some((session) => session.oldest) ? priceDayOf(signal) : null;
    return day || own ? { ...position, ...(day ? { oldPriceDay: day } : {}), ...(own ? { priceDay: own } : {}) } : position;
  });
  const dayOf = (symbol: string) => priceDayOf(data.signals.find((one) => one.symbol === symbol)!);
  const shorts = sessions.some((session) => session.oldest) ? summary.shorts?.map((short) => (short.priceMissing ? short : { ...short, priceDay: dayOf(short.symbol) ?? undefined })) : undefined;
  const dated = shorts !== undefined || positions.some((position, at) => position !== summary.positions[at]);
  if (!sessions.length && !dated) return summary;
  return { ...summary, ...(dated ? { positions } : {}), ...(shorts ? { shorts } : {}), ...(sessions.length ? { priceSessions: sessions } : {}) };
}

/**
 * Mark the open positions to the latest scan price and roll up the account analytics. A share that has split since a buy
 * is counted in the shares of its price's day, as in a signed-in reader's account. `selling` is as it is there too.
 */
export async function getPaperAccountSummary(selling?: string): Promise<PaperAccountSummary> {
  const book = deviceBook();
  if (!book) return { ...emptyPaperAccountSummary(), currency: DEVICE_CURRENCY };
  const data = await getDashboardData();
  const signalOf = (symbol: string) => data.signals.find((s) => s.symbol === symbol);
  // With no price it is valued at what was paid, and no split is asked about.
  const became = (row: SavedBuy, splitsOf: SplitsOf) => {
    const signal = signalOf(row.symbol);
    return signal && markPrice(signal) ? buyBecame(row, priceDayOf(signal) ?? exchangeDay(new Date(), exchangeOf(row.symbol)), splitsOf) : 1;
  };

  // As in a signed-in reader's account: each share is in its own currency, and a total only holds what has a rate.
  const sales = [...book.closed, ...book.older];
  const [rates, splitsOf] = await Promise.all([
    paperRates([...book.positions, ...sales].map((row) => row.symbol), DEVICE_CURRENCY),
    readTradeSplits(book.positions.flatMap(savedBuys).filter((row) => became(row, () => null) === null).map((row) => row.symbol), selling),
  ]);
  const notCounted = new Set<string>();

  let totalInvested = 0;
  let marketValue = 0;
  let totalPnl = 0;
  const positions = book.positions.map(({ symbol, quantity: bought, avgEntryPrice: paid, totalFees, openedAt, buys }) => {
    const rows = savedBuys({ symbol, quantity: bought, avgEntryPrice: paid, totalFees, openedAt, buys });
    const held = heldInLaterShares({ quantity: bought, average_price: paid }, rows, rows.map((row) => became(row, splitsOf)));
    const p = { symbol, quantity: held?.quantity ?? bought, avgEntryPrice: held?.average_price ?? paid, totalFees, openedAt };
    // A price from after a split that could not be read is not set against what was paid before it.
    const price = held ? markPrice(signalOf(symbol)) : 0;
    const currentPrice = price || p.avgEntryPrice;
    const rate = rates.perUnit(p.symbol);
    const cost = p.avgEntryPrice * p.quantity * (rate ?? 1);
    const mv = currentPrice * p.quantity * (rate ?? 1);
    const unrealisedPnl = round2(mv - cost - p.totalFees * (rate ?? 1));
    const saleCurrencyCost = currencyCostOn(currentPrice, p.symbol, DEVICE_CURRENCY, p.quantity);
    if (rate === null) notCounted.add(p.symbol);
    else {
      totalInvested += cost;
      marketValue += mv;
      totalPnl += unrealisedPnl;
    }
    const unrealisedPnlPct = cost > 0 ? round2((unrealisedPnl / cost) * 100) : 0;
    // Raise a flag when a position crosses a fresh ±5% band (deduped inside the store). It goes in this same book.
    if (held) maybeFlagPositionMove(DEMO_OWNER, p.symbol, unrealisedPnlPct);
    return {
      ...p,
      currentPrice: round2(currentPrice),
      marketValue: round2(mv),
      unrealisedPnl,
      unrealisedPnlPct,
      // No scan price: the mark above is the entry price, so the P/L is fees only and not a measurement.
      ...(price ? {} : { priceMissing: true }),
      ...(held ? {} : { splitsUnread: true }),
      currency: tradingCurrency(p.symbol),
      ...(rate === null ? { notCounted: true } : {}),
      ...(saleCurrencyCost ? { saleCurrencyCost } : {}),
    };
  });

  // Account P/L sums the fee-inclusive position P/L so the rollup reconciles with the rows.
  const unrealisedPnl = round2(totalPnl);
  const analytics = computeTradeAnalytics(sales.flatMap(({ symbol, realisedPnl }) => {
    const rate = rates.perUnit(symbol);
    if (rate === null) notCounted.add(symbol);
    return rate === null ? [] : [round2(realisedPnl * rate)];
  }));
  // Equity = starting cash + locked-in realised P/L + open unrealised P/L.
  const equity = round2(STARTING_PAPER_CASH + analytics.realisedPnl + unrealisedPnl);
  // A total with a share left out of it is not a point on the account's line, nor is one with a share whose splits were not read.
  if (!notCounted.size && !positions.some((position) => position.splitsUnread)) snapshotEquity(book, equity);
  return withPriceSessions({
    positions: positions.sort((a, b) => b.marketValue - a.marketValue),
    totalInvested: round2(totalInvested),
    marketValue: round2(marketValue),
    unrealisedPnl,
    unrealisedPnlPct: totalInvested > 0 ? round2((unrealisedPnl / totalInvested) * 100) : 0,
    openPositions: positions.length,
    fillCount: book.fills,
    startingEquity: STARTING_PAPER_CASH,
    equity,
    // Oldest -> newest for the sparkline (series stored newest-first).
    equityCurve: book.line.length ? book.line.map((p) => p.equity).reverse() : [STARTING_PAPER_CASH],
    realisedPnl: analytics.realisedPnl,
    closedTrades: analytics.closedTrades,
    wins: analytics.wins,
    losses: analytics.losses,
    winRate: analytics.winRate,
    avgWin: analytics.avgWin,
    avgLoss: analytics.avgLoss,
    expectancy: analytics.expectancy,
    dataSource: 'demo',
    currency: DEVICE_CURRENCY,
    ...(rates.used.length ? { rates: rates.used } : {}),
    ...(notCounted.size ? { notCounted: [...notCounted].sort() } : {}),
  }, data);
}

/**
 * A zero-state summary: for a caller with no session on a site with accounts, and for a page drawn
 * on the server of a site with none, which has no book to read.
 */
export function emptyPaperAccountSummary(): PaperAccountSummary {
  return {
    positions: [],
    totalInvested: 0,
    marketValue: 0,
    unrealisedPnl: 0,
    unrealisedPnlPct: 0,
    openPositions: 0,
    fillCount: 0,
    startingEquity: STARTING_PAPER_CASH,
    equity: STARTING_PAPER_CASH,
    equityCurve: [STARTING_PAPER_CASH],
    realisedPnl: 0,
    closedTrades: 0,
    winRate: 0,
    avgWin: 0,
    avgLoss: 0,
    expectancy: 0,
    dataSource: 'demo',
  };
}
