/**
 * What the Trade log's pictures read (trades-log-v3.html): the reader's portfolio as one line with each logged trade
 * marked on its day, and each bought share's own line since the trade. Figures only: the screen draws them.
 */
import type { ChartPin } from '@/components/ScreenKitCharts';
import { savedDay } from '@/components/trades/trade-day';
import { tradePrice, type HoldingTrade } from '@/components/trades/useTradeLogs';
import { formatShares } from '@/lib/format';
import { placeOf, placeOfBuy, withRoom, type MarkedLine } from '@/lib/line-marks';
import { RATES_CREDIT } from '@/lib/market/aud-per-usd';
import { inAustralianDollars } from '@/lib/market/in-australian-dollars';
import { whyWords } from '@/lib/portfolio-first-card';
import { timeWeightedLine, type ClosesBySymbol, type LeftOutOfLine } from '@/lib/portfolio-lines';
import { currencyOf } from '@/lib/portfolio-totals';
import type { FrameMarket } from '@/lib/request-portfolio-frame';
import { dayWords } from '@/lib/track-record';
import type { PortfolioHolding } from '@/types/scanner';

/** The card's periods. `Held` is the whole time something has been held. */
export type TradeSpan = '1M' | '3M' | '1Y' | 'Held';

/** The day a trade can be placed on: the one its row shows. Null where none was given, which is never guessed. */
export function tradeDayOf(trade: HoldingTrade): string | null {
  const saved = savedDay(trade);
  return saved.kind === 'none' ? null : saved.day;
}

const DAY_MS = 86_400_000;
/** Closes that start this long after the trade, or stopped this long ago, do not cover it. */
const NEAR_DAYS = 10;
/** Points in a line 44px wide. Five years of closes in every row would be thousands more than it can show. */
const POINTS = 60;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

export interface SinceTrade {
  /** Percent from the close on the trade's day, oldest first, the last one the figure beside it. */
  points: number[];
  changePct: number;
  /** The day of the last close in it (YYYY-MM-DD). */
  to: string;
}

/**
 * What a share has done since a trade: from the close on its day, or the last one before it, to the latest close.
 * A day still trading has no close yet, so its price so far is left off.
 * Close to close from one series, as the reason's 30 and 90 days are, so a share split cannot invent a gain.
 * Null where there is no close for the day, or none after it yet.
 */
export function sinceTrade(day: string | null, series: ClosesBySymbol[string], today: string): SinceTrade | null {
  if (!day || !series) return null;
  let start = -1;
  while (start + 1 < series.dates.length && series.dates[start + 1]! <= day) start += 1;
  const last = series.dates.length - (series.lastDayFinished === false ? 2 : 1);
  const from = series.closes[start];
  if (start < 0 || last <= start || !from || !(from > 0)) return null;
  if (daysApart(series.dates[start]!, day) > NEAR_DAYS || daysApart(series.dates[last]!, today) > NEAR_DAYS) return null;
  const every = series.closes.slice(start, last + 1).map((close) => (close / from - 1) * 100);
  const step = Math.max(1, (every.length - 1) / (POINTS - 1));
  const points = Array.from({ length: Math.min(every.length, POINTS) }, (_, place) => every[Math.round(place * step)]!);
  return { points, changePct: every[every.length - 1]!, to: series.dates[last]! };
}

export interface TradeLine extends MarkedLine {
  changePct: number;
  /** What the line leaves out and the money it is in, one sentence each. */
  facts: string[];
}
/** `open`: holdings with no purchase date, for the reader to add one. */
export type TradeLineRead = { open: string[] } & ({ line: TradeLine } | { why: string[] });

/**
 * The reader's portfolio as one line, time weighted, as Portfolio's own period lines are. In one currency it is drawn in
 * that money. US and Australian shares together are first restated in Australian dollars at each day's rate; with no
 * rates read there is no line, and it says so.
 */
export function tradeLine(holdings: PortfolioHolding[], closes: ClosesBySymbol | null, market: FrameMarket | null, span: TradeSpan): TradeLineRead {
  if (holdings.length === 0) return { why: ['No line yet.', 'It follows what you hold.'], open: [] };
  if (!closes) return { why: ['No line is drawn: the daily prices of your holdings could not be read.'], open: [] };
  const mixed = new Set(holdings.map(currencyOf)).size > 1;
  const inAud = mixed && market ? inAustralianDollars(holdings, closes, market, null, market.rates ?? null) : null;
  if (mixed && !inAud) return { why: ['No line is drawn: the daily exchange rates could not be read just now.'], open: [] };
  const read = timeWeightedLine(inAud?.holdings ?? holdings, inAud ? (inAud.closes ?? {}) : closes, null, null, span);
  if (!read) return { why: ['No line is drawn: the daily prices of your holdings could not be read.'], open: [] };
  const unrated = [...new Set((inAud?.leftOut ?? []).map(({ symbol }) => symbol))].map((symbol): LeftOutOfLine => ({ symbol, reason: 'rate' }));
  const out = [...read.leftOut, ...unrated];
  const left = out.length ? `Left out of the line: ${whyWords(out)}.` : null;
  const open = read.leftOut.filter(({ reason }) => reason === 'date').map(({ symbol }) => symbol);
  if (read.changePct === null || read.days.length < 2) return { why: ['No line is drawn yet.', ...(left ? [left] : [])], open };
  const facts = [
    read.lastDayOpen ? 'The last day is still trading, so its point is the day so far.' : null,
    left,
    ...(inAud ? ["The line is in Australian dollars, each day at that day's exchange rate.", `Exchange rates: ${RATES_CREDIT.name}.`, `${RATES_CREDIT.worked}.`] : []),
  ];
  return { line: { dates: read.days, own: read.points, changePct: read.changePct, facts: facts.filter((fact): fact is string => fact !== null) }, open };
}

export interface TradeMarks {
  pins: ChartPin[];
  /** Trades that fall on the line, with room for a mark or not. */
  placed: number;
  notes: string[];
}

/** The trades on the line, each on its day. An undone trade is not one, and a trade with no day has no place. */
export function tradeMarks(trades: HoldingTrade[], line: MarkedLine): TradeMarks {
  const placed = trades.flatMap((trade) => {
    const day = trade.status === 'applied' ? tradeDayOf(trade) : null;
    if (!day || day < line.dates[0]!) return [];
    const kind = trade.side === 'sell' ? ('sell' as const) : ('buy' as const);
    const at = kind === 'buy' ? placeOfBuy(day, line) : placeOf(day, line);
    if (at === null) return [];
    return [{ kind, day, at, title: `${kind === 'buy' ? 'Bought' : 'Sold'} · ${dayWords(day)}`, detail: `${formatShares(Math.abs(trade.quantity_delta))} ${trade.symbol} at ${tradePrice(trade)}` }];
  }).sort((a, b) => b.day.localeCompare(a.day));
  const drawn = withRoom(placed, line.dates.length);
  const crowded = placed.length - drawn.length;
  const undated = trades.filter((trade) => trade.status === 'applied' && !tradeDayOf(trade)).length;
  return {
    // In date order, so the keyboard walks the line from left to right.
    pins: [...drawn].sort((a, b) => a.at - b.at).map(({ kind, at, title, detail }): ChartPin => ({ kind, at, title, detail })),
    placed: placed.length,
    notes: [
      ...(crowded ? [`${crowded} of these ${crowded === 1 ? 'has' : 'have'} no mark, because another mark is too close.`] : []),
      ...(undated ? [undated === 1 ? '1 trade has no day saved, so it has no mark.' : `${undated} trades have no day saved, so they have no mark.`] : []),
      ...(drawn.some(({ kind }) => kind === 'sell') ? ['Your line follows what you hold now, so a sale is marked but does not move it.'] : []),
    ],
  };
}
