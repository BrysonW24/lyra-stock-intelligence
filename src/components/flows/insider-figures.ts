import type { DateDot, PinKind } from '@/components/ScreenKitCharts';
import type { InsiderFeed } from '@/lib/emerging-winner/flow';
import { insiderWord } from '@/lib/emerging-winner/insider-words';
import { formatCurrency, formatShares } from '@/lib/format';
import { noYear, withWeekday, writtenDay } from '@/lib/local-day';

/** One line of a stored Form 4: shares at one price. */
type Line = Extract<InsiderFeed, { status: 'ready' }>['trades'][number];
export type Side = Line['side'];
type Lot = Pick<Line, 'date' | 'shares' | 'price_usd'>;

/** One filing's buys, or one filing's sales: its lines added up. */
export type InsiderTrade = Pick<Line, 'symbol' | 'side' | 'filed' | 'url' | 'readAt' | 'company' | 'role'> & { value: number; lots: Lot[] };

/** One row of the feed: what one company's insiders did on one side, filed within a week of the newest. */
export interface InsiderRow {
  /** Kept in the address when the row is opened. */
  id: string;
  symbol: string;
  side: Side;
  value: number;
  /** Newest first. */
  trades: [InsiderTrade, ...InsiderTrade[]];
}

const DAY = 86_400_000;
/** Filings this close together are one row, as explore-flows-v3.html draws "3 directors". */
const TOGETHER = 7 * DAY;
/** The feed holds 30 days, so its first and last are 29 apart. */
const SPAN = 29;

/** Every mark on this page is an insider's: the kit's ring for a buy and its sold triangle for a sale. */
export const MARK = { buy: 'insider', sell: 'sell' } as const satisfies Record<Side, PinKind>;
export const DID: Record<Side, string> = { buy: 'Bought', sell: 'Sold' };
const NOUN: Record<Side, string> = { buy: 'buy', sell: 'sale' };

/** "1 buy", "3 sales", "no sales". */
export const countOf = (count: number, side: Side) => `${count || 'no'} ${NOUN[side]}${count === 1 ? '' : 's'}`;

/** The filing's lines as trades, in the feed's order: newest filing first. */
export function tradesOf(lines: Line[]): InsiderTrade[] {
  const byFiling = new Map<string, InsiderTrade>();
  for (const { date, shares, price_usd, value_usd, ...filing } of lines) {
    const key = `${filing.url} ${filing.side}`;
    const held = byFiling.get(key);
    const lot = { date, shares, price_usd };
    if (held) {
      held.lots.push(lot);
      held.value += value_usd;
    } else byFiling.set(key, { ...filing, value: value_usd, lots: [lot] });
  }
  return [...byFiling.values()];
}

/** The feed's rows, newest first. A filing joins its company's row on the same side when it is within a week of the row's newest. */
export function rowsOf(trades: InsiderTrade[]): InsiderRow[] {
  const rows: InsiderRow[] = [];
  const open = new Map<string, InsiderRow>();
  for (const trade of trades) {
    const key = `${trade.symbol} ${trade.side}`;
    const row = open.get(key);
    if (row && Date.parse(row.trades[0].filed) - Date.parse(trade.filed) <= TOGETHER) {
      row.trades.push(trade);
      row.value += trade.value;
      continue;
    }
    const next: InsiderRow = { id: `${trade.symbol}-${trade.side}-${trade.filed}`, symbol: trade.symbol, side: trade.side, value: trade.value, trades: [trade] };
    rows.push(next);
    open.set(key, next);
  }
  return rows;
}

const UNITS = [{ from: 999_950_000, size: 1e9, word: 'B' }, { from: 999_950, size: 1e6, word: 'M' }, { from: 999.5, size: 1e3, word: 'K' }];

/** "US$1.2M", "US$1.4B", "US$250". A unit starts where the one below it would print as 1,000. */
export function usd(amount: number): string {
  const unit = UNITS.find(({ from }) => amount >= from);
  if (unit) return `US$${(amount / unit.size).toFixed(1)}${unit.word}`;
  return amount < 1 ? `US${formatCurrency(amount)}` : `US$${Math.round(amount)}`;
}

/** The day of a row's oldest filing, where that is not its newest one's. */
const since = ({ trades }: InsiderRow) => {
  const oldest = trades.at(-1)!.filed;
  return oldest === trades[0].filed ? null : oldest;
};

/** "Director · 22 Dec", or "3 filings · 16 Dec": Lyra keeps no name, so it never says how many people filed. */
export function whoWords({ trades }: InsiderRow): string {
  return `${trades.length === 1 ? insiderWord(trades[0].role) : `${trades.length} filings`} · ${noYear(trades[0].filed)}`;
}

/** "Bought US$1.2M", or "Bought US$2.6M since 9 Dec" for filings on several days. */
export function didWords(row: InsiderRow): string {
  const from = since(row);
  return `${DID[row.side]} ${usd(row.value)}${from ? ` since ${noYear(from)}` : ''}`;
}

const A_PERSON: Record<string, string> = { Director: 'A director', Officer: 'An officer', 'Chief executive': 'The chief executive', 'Large shareholder': 'A large shareholder' };

/** What an opened row is headed by: "A director bought", or "3 insider buys". */
export function titleOf({ trades, side }: InsiderRow): string {
  if (trades.length > 1) return `${trades.length} insider ${NOUN[side]}s`;
  return `${A_PERSON[insiderWord(trades[0].role)] ?? 'An insider'} ${DID[side].toLowerCase()}`;
}

/** "US$1.2M, filed Tue 22 Dec", or "US$2.6M, filed 9 Dec to Wed 16 Dec". */
export function filedWords(row: InsiderRow): string {
  const from = since(row);
  return `${usd(row.value)}, filed ${from ? `${noYear(from)} to ` : ''}${withWeekday(row.trades[0].filed)}`;
}

/** The day or days its shares changed hands: "5 Oct 2026", "5 Oct to 7 Oct 2026". A line with no day on the form is said. */
export function tradedWords(lots: Lot[]): string {
  const days = [...new Set(lots.flatMap(({ date }) => (date ? [date] : [])))].sort();
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return 'Trade date not recorded';
  const span = first === last ? writtenDay(last) : `${first.slice(0, 4) === last.slice(0, 4) ? noYear(first) : writtenDay(first)} to ${writtenDay(last)}`;
  return lots.some(({ date }) => !date) ? `${span}, some with no day recorded` : span;
}

const each = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });

/** "20 at US$12.50" for one line of the form. */
export const lotWords = ({ shares, price_usd }: Lot) => `${formatShares(shares)} at US$${each.format(price_usd)}`;

/** "20 at US$12.50, US$250.00 in all", or "1,200 at US$12.10 to US$12.50, ..." for a filing with several prices. */
export function sharesWords({ lots, value }: InsiderTrade): string {
  const prices = lots.map(({ price_usd }) => price_usd);
  const [low, high] = [Math.min(...prices), Math.max(...prices)].map((price) => `US$${each.format(price)}`);
  const shares = lots.reduce((sum, lot) => sum + lot.shares, 0);
  return `${formatShares(shares)} at ${low === high ? low : `${low} to ${high}`}, US${formatCurrency(value)} in all`;
}


/** One side of the 30 days: how many trades, what they came to, and each day one was filed, oldest first. */
export interface SideFigures {
  count: number;
  value: number;
  days: string[];
}

function figuresOf(trades: InsiderTrade[], side: Side): SideFigures {
  const own = trades.filter((trade) => trade.side === side);
  return { count: own.length, value: own.reduce((sum, trade) => sum + trade.value, 0), days: [...new Set(own.map(({ filed }) => filed))].sort() };
}

/** The last 30 days: bought against sold, and a mark for each day a buy or a sale was filed on the line from its first day to the scan's. */
export interface ThirtyDays {
  bought: SideFigures;
  sold: SideFigures;
  dots: DateDot[];
  ticks: Array<{ text: string; at: number }>;
  /** What a screen reader hears for the line. */
  said: string;
}

/** "24 Nov, 29 Nov and 9 Dec". */
export const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join(''));

export function thirtyDays(scanned: string, trades: InsiderTrade[]): ThirtyDays {
  const last = Date.parse(new Date(scanned).toISOString().slice(0, 10));
  const dayAt = (place: number) => new Date(last - (SPAN - place) * DAY).toISOString().slice(0, 10);
  const spot = (day: string) => 1 - (last - Date.parse(day)) / (SPAN * DAY);
  const [bought, sold] = [figuresOf(trades, 'buy'), figuresOf(trades, 'sell')];
  const marks = (['buy', 'sell'] as const).flatMap((side) => (side === 'buy' ? bought : sold).days.map((day) => ({ name: `${DID[side]}, filed ${noYear(day)}`, at: spot(day), pin: MARK[side] })));
  const middle = Math.floor(SPAN / 2);
  const daysSaid = [
    bought.count ? `${countOf(bought.count, 'buy')} on ${listed(bought.days.map(noYear))}` : '',
    sold.count ? `${countOf(sold.count, 'sell')} on ${listed(sold.days.map(noYear))}` : '',
  ].filter(Boolean).join('; ');
  return {
    bought,
    sold,
    // In day order, so a day with both, or two days side by side, step up from the line and never sit on each other.
    dots: marks.sort((a, b) => a.at - b.at),
    ticks: [0, middle, SPAN].map((place) => ({ text: noYear(dayAt(place)), at: place / SPAN })),
    said: `By the day filed, ${noYear(dayAt(0))} to ${noYear(dayAt(SPAN))}: ${daysSaid}`,
  };
}

/** What one company's insiders filed in the 30 days, its own side first: "2 buys filed, no sales". */
export function companyWords(trades: InsiderTrade[], symbol: string, side: Side): string {
  const own = trades.filter((trade) => trade.symbol === symbol);
  const count = (which: Side) => own.filter((trade) => trade.side === which).length;
  const other: Side = side === 'buy' ? 'sell' : 'buy';
  return `${countOf(count(side), side)} filed, ${countOf(count(other), other)}`;
}
