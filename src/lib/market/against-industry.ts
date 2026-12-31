/**
 * A stock against its industry (mockups/stock-against-industry-v3.html): how far it moved, less how far the middle of
 * the other companies moved. Pure. The industry is SEC's own code for each company, among the US companies Lyra scans, so
 * it is never called the whole industry.
 *
 * - The middle is the median of the OTHERS: the stock is not in it, and one huge riser cannot drag it up.
 * - Two share classes are one company.
 * - Every figure in a comparison runs from the same close to the same close. A company without both is left out and named,
 *   never filled from another day.
 * - Under five others there is no comparison, the same limit as "Where it sits".
 *
 * Moves are whole tenths of a percent, as they are printed, so the points, the counts and the order agree with the figures on
 * the screen.
 */
import { tradingCurrency } from '@/lib/fx';
import { FACT_DAYS, MIN_PEERS } from '@/lib/ingestion/company-facts';
import type { IndustryRow } from '@/lib/ingestion/size-rank';
import type { DatedClose } from '@/lib/live-signals';
import { dayBefore } from '@/lib/portfolio-lines';
import type { SignalRow, TickerSetting } from '@/types/scanner';
import type { Move } from './moves';

const DAY_MS = 86_400_000;
/** The share of the others that must have the day's close. Under it the comparison has not loaded, as Radar has it. */
const ENOUGH = 0.8;
/** A year's read can start a few days after the day asked for. Past this the record does not cover the period. */
const LATE_DAYS = 7;

export const INDUSTRY_SPANS = ['close', '1M', '3M', '1Y'] as const;
export type IndustrySpan = (typeof INDUSTRY_SPANS)[number];
const MONTHS: Record<Exclude<IndustrySpan, 'close'>, number> = { '1M': 1, '3M': 3, '1Y': 12 };

/** A company with no figure for the period. `day` is the close it lacks, null when none of its prices could be read. */
export interface LeftOutPeer {
  symbol: string;
  day: string | null;
}

export interface IndustryView {
  span: IndustrySpan;
  /** The two closes every figure runs between, YYYY-MM-DD. */
  from: string;
  to: string;
  mine: number;
  /** The others with both closes, furthest up first, level ones A to Z. */
  others: Move[];
  leftOut: LeftOutPeer[];
  /** The median of the others, and the stock's move less it. Null when under five of them have both closes. */
  middle: number | null;
  ahead: number | null;
  /** The two lines over the period, in percent from its first close. Null for the last close, which is one day. */
  chart: { days: string[]; mine: Array<number | null>; middle: Array<number | null> } | null;
}

export interface IndustryGroup {
  /** SEC's own words for the industry. */
  industry: string;
  /** The other companies, each as its listings. */
  peers: string[][];
}

type Scanned = Pick<TickerSetting, 'symbol' | 'isActive' | 'scanEnabled'>;
type Listed = Pick<SignalRow, 'symbol' | 'sample'>;

/** The other scanned US companies SEC puts in this stock's industry. Null when Lyra holds no recent industry for the stock. */
export function industryGroup(symbol: string, tickers: readonly Scanned[], signals: readonly Listed[], industries: readonly IndustryRow[], now: Date): IndustryGroup | null {
  const fresh = new Map(industries.filter((row) => now.getTime() - Date.parse(row.read_at) <= FACT_DAYS * DAY_MS).map((row) => [row.symbol, row.value ?? {}]));
  const mine = fresh.get(symbol);
  if (!mine || typeof mine.sic !== 'string' || typeof mine.industry !== 'string' || !Number.isInteger(mine.cik)) return null;
  const notScanned = new Set(tickers.filter((ticker) => ticker.isActive === false || ticker.scanEnabled === false).map((ticker) => ticker.symbol));
  const names = new Set([...tickers.map((ticker) => ticker.symbol), ...signals.filter((signal) => !signal.sample).map((signal) => signal.symbol)]);
  const companies = new Map<unknown, string[]>();
  for (const name of [...names].sort()) {
    const other = fresh.get(name);
    if (!other || other.sic !== mine.sic || other.cik === mine.cik || notScanned.has(name) || tradingCurrency(name) !== 'USD') continue;
    const company = other.cik ?? name;
    companies.set(company, [...(companies.get(company) ?? []), name]);
  }
  return { industry: mine.industry, peers: [...companies.values()] };
}

/** A name's closes by day. A day with no close is not in it. */
export type ClosesByDay = ReadonlyMap<string, number>;

export function closesByDay(closes: readonly DatedClose[]): ClosesByDay {
  return new Map(closes.flatMap(({ day, close }) => (close === null ? [] : [[day, close] as const])));
}

/** Rounded away from nought either way, as the figure prints, and never a minus nought. */
const rounded = (value: number) => Math.sign(value) * Math.round(Math.abs(value)) || 0;
const change = (from: number, to: number) => (to / from - 1) * 100;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

/** The first of a company's listings with both closes, or null. */
const listingWith = (listings: string[], closes: ReadonlyMap<string, ClosesByDay>, from: string, to: string) =>
  listings.find((name) => closes.get(name)?.has(from) && closes.get(name)?.has(to)) ?? null;

function viewOf(own: ClosesByDay, peers: string[][], closes: ReadonlyMap<string, ClosesByDay>, span: IndustrySpan, from: string, to: string, days: string[]): IndustryView {
  const others: Move[] = [];
  const leftOut: LeftOutPeer[] = [];
  for (const listings of peers) {
    const name = listingWith(listings, closes, from, to);
    if (name) {
      const read = closes.get(name)!;
      others.push({ symbol: name, tenths: rounded(change(read.get(from)!, read.get(to)!) * 10) });
      continue;
    }
    const read = listings.map((listing) => closes.get(listing)).find(Boolean);
    leftOut.push({ symbol: listings[0]!, day: !read ? null : read.has(to) ? from : to });
  }
  others.sort((a, b) => b.tenths - a.tenths || (a.symbol < b.symbol ? -1 : 1));
  const mine = rounded(change(own.get(from)!, own.get(to)!) * 10);
  const middle = others.length >= MIN_PEERS ? rounded(median(others.map(({ tenths }) => tenths))) : null;
  const base = { span, from, to, mine, others, leftOut, middle, ahead: middle === null ? null : mine - middle };
  if (span === 'close' || middle === null) return { ...base, chart: null };
  const counted = others.map((other) => closes.get(other.symbol)!);
  return {
    ...base,
    chart: {
      days,
      mine: days.map((day) => (own.has(day) ? change(own.get(from)!, own.get(day)!) : null)),
      // A day most of them have no close for has no middle: a middle of a different few would jump.
      middle: days.map((day) => {
        const moves = counted.flatMap((read) => (read.has(day) ? [change(read.get(from)!, read.get(day)!)] : []));
        return moves.length >= counted.length * ENOUGH ? median(moves) : null;
      }),
    },
  };
}

/** The day the comparison ends on: the stock's newest close that four in five of the others also have, or the session before it. */
function lastShared(mine: readonly DatedClose[], peers: string[][], closes: ReadonlyMap<string, ClosesByDay>): number | null {
  for (let at = mine.length - 1; at >= Math.max(1, mine.length - 2); at -= 1) {
    const [before, last] = [mine[at - 1]!, mine[at]!];
    if (before.close === null || last.close === null) continue;
    const have = peers.filter((listings) => listingWith(listings, closes, before.day, last.day)).length;
    if (have >= peers.length * ENOUGH) return at;
  }
  return null;
}

/**
 * The stock's move at the last close, then over each longer period its own record covers. `mine` is its closes in day order
 * with a day it lacks as null. Null when too few closes came back to compare fairly.
 */
export function againstIndustry(mine: readonly DatedClose[], peers: string[][], closes: ReadonlyMap<string, ClosesByDay>, spans: readonly IndustrySpan[] = INDUSTRY_SPANS): IndustryView[] | null {
  const end = lastShared(mine, peers, closes);
  if (end === null) return null;
  const own = closesByDay(mine);
  const to = mine[end]!.day;
  return spans.flatMap((span) => {
    let from = mine[end - 1]!.day;
    if (span !== 'close') {
      const start = dayBefore(to, { months: MONTHS[span] });
      const held = [...own.keys()];
      const base = held.filter((day) => day <= start).at(-1) ?? held[0]!;
      if (base > dayBefore(start, { days: -LATE_DAYS })) return [];
      from = base;
    }
    const days = mine.map(({ day }) => day).filter((day) => day >= from && day <= to);
    return [viewOf(own, peers, closes, span, from, to, days)];
  });
}
