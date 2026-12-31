/**
 * One holding's own price against the price paid, for a holding once it is opened (portfolio-holding-v3.html).
 * Pure: the card reads the daily closes and the kit draws. The prices are the ones the holding's small chart is
 * worked out from (`holdingLines`), so "since bought" starts on the purchase day and ends on the price its row shows.
 * Nothing here says what to do.
 */
import { formatSharePrice } from '@/lib/format';
import { onYourLine } from '@/lib/line-marks';
import { dayOfWeekWords } from '@/lib/portfolio-first-card';
import { holdingLines, type ClosesBySymbol, type LineSpan, type NotInLine } from '@/lib/portfolio-lines';
import { LEAST } from '@/lib/portfolio-tiles';
import { costOf, hasCost } from '@/lib/portfolio-totals';
import type { ActionsBySymbol } from '@/lib/request-holding-actions';
import { dayWords } from '@/lib/track-record';
import type { PortfolioHolding } from '@/types/scanner';

export interface HoldingPriceLine {
  /** YYYY-MM-DD, oldest first, from the day the line starts. */
  days: string[];
  /** The share's price on each of those days, in its own currency. */
  prices: number[];
  /** The last figure is of a day still trading: the latest trade, not yet a close. */
  open: boolean;
  /** Why the line starts after the period does. Null when it does not, and always on "since bought". */
  late: 'bought' | 'listed' | null;
  /** YYYY-MM-DD, the first purchase day saved. A US trade on a Friday is a Saturday in Sydney, so it need not be one of `days`. */
  bought: string | null;
}

/** A mark on the line: its place in the line's days, and what happened that day. */
export interface HoldingLineMark {
  at: number;
  kind: 'buy' | 'sell' | 'dividend';
}

/**
 * The holding's line over the period, or why it has none. A price comes back the same whatever it is measured from,
 * so a lot with no cost saved is measured from 1: it still has a line since it was bought, with no price paid beside it.
 */
export function holdingPriceLine(lots: PortfolioHolding[], closes: ClosesBySymbol, span: LineSpan): { line: HoldingPriceLine | null; why: NotInLine | null } {
  const measured = lots.map((lot) => (hasCost(lot) ? lot : { ...lot, averagePrice: 1 }));
  const read = holdingLines(measured, closes, null, span);
  const made = read?.lines[0];
  if (!read || !made) return { line: null, why: read?.leftOut[0]?.reason ?? 'closes' };
  const days: string[] = [];
  const prices: number[] = [];
  made.points.forEach((point, place) => {
    if (point === null) return;
    days.push(read.days[place]!);
    prices.push(made.base * (1 + point / 100));
  });
  // Two closes a hair apart would be drawn as a climb, the small chart's own rule.
  if (prices.length < LEAST[span]) return { line: null, why: 'new' };
  const bought = lots.flatMap((lot) => (lot.purchaseDate ? [lot.purchaseDate.slice(0, 10)] : [])).sort()[0] ?? null;
  return { line: { days, prices, open: made.lastDayOpen, late: made.late, bought }, why: null };
}

/**
 * The price paid a share, buying fees included, as the gain on the holding's row is measured. Null where no cost is
 * saved, or a share split leaves the count in doubt: then there is no price to set the line against.
 */
export function paidAShare(lots: PortfolioHolding[]): { price: number; fees: boolean } | null {
  const shares = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  if (!(shares > 0) || lots.some((lot) => !hasCost(lot) || Boolean(lot.splitCheck) || Boolean(lot.splitUnclear))) return null;
  return { price: lots.reduce((sum, lot) => sum + costOf(lot), 0) / shares, fees: lots.some((lot) => (lot.brokerageFee ?? 0) > 0) };
}

/**
 * Where the price paid sits against the prices drawn. Up to a little over the line's own span past either end, the
 * scale widens to hold it, as the name's own page does for a level. Further off it would flatten the line, so it is
 * not drawn and the words under the chart say which way it lies.
 */
export function paidAgainst(prices: number[], paid: number): 'on' | 'above' | 'below' {
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const reach = (high - low || high * 0.02) * 1.1;
  return paid > high + reach ? 'above' : paid < low - reach ? 'below' : 'on';
}

/**
 * The marks on the line: each dividend on its ex-date and the purchase on its day, thinned where two would sit on
 * each other (`onYourLine`). "Since bought" starts on the purchase day, so it always has its buy mark, on the first
 * figure, even where that day was one nothing traded on. `words` says every dividend the line leaves without a mark:
 * how many had no room, and why there is none at all. One sentence each, and never "you", so the sample has the same.
 */
export function holdingLineMarks(lots: PortfolioHolding[], actions: ActionsBySymbol | null, line: HoldingPriceLine, span: LineSpan): { marks: HoldingLineMark[]; words: string[] } {
  const { events, pins, unread, doubted } = onYourLine({ holdings: lots, sales: null, actions, line: { dates: line.days, own: line.prices } });
  const marks: HoldingLineMark[] = pins.flatMap(({ at, kind }) => (kind === 'buy' || kind === 'sell' || kind === 'dividend' ? [{ at, kind }] : []));
  if (span === 'Bought' && lots.some((lot) => lot.purchaseDate) && !marks.some(({ kind }) => kind === 'buy')) marks.unshift({ at: 0, kind: 'buy' });

  const all = events.filter(({ kind }) => kind === 'dividend').length;
  const missing = all - marks.filter(({ kind }) => kind === 'dividend').length;
  const inside = (exDate: string) => exDate >= line.days[0]! && exDate <= line.days[line.days.length - 1]!;
  // With no purchase day nobody can say which dividends were on these shares, so none is marked.
  const undated = lots.every((lot) => !lot.purchaseDate) && lots.some((lot) => {
    const known = actions?.[lot.symbol];
    return !known || known.dividends.some(({ exDate }) => inside(exDate));
  });
  const words = [
    missing > 0 ? `${all === 1 ? '1 dividend has' : `${missing} of ${all} dividends ${missing === 1 ? 'has' : 'have'}`} no mark, because another mark is too close.` : null,
    unread.length > 0 ? 'The dividends could not be read, so none is marked.' : null,
    doubted.length > 0 ? 'Dividends are not marked until the share split is checked.' : null,
    undated ? 'Dividends are not marked, because no purchase date is saved.' : null,
  ];
  return { marks, words: words.filter((sentence): sentence is string => sentence !== null) };
}

const OVER: Record<Exclude<LineSpan, 'Bought'>, string> = { '1W': 'Over 1 week', '1M': 'Over 1 month', '1Y': 'Over 1 year' };
/** The period in words. Look around's sample is nobody's own holding, so with `sample` nothing here says "you". */
const over = (span: LineSpan, sample: boolean) => (span === 'Bought' ? (sample ? 'Since it was bought' : 'Since you bought') : OVER[span]);
/** "Price you paid, US$100.00" in the key under the chart, or "Price paid" on the sample. */
export const paidKeyWords = (text: string, sample = false) => `Price ${sample ? 'paid' : 'you paid'}, ${text}`;

/**
 * Under the chart, one sentence each: the period and the day it runs to, where a line that starts late starts, and
 * the price paid where it is too far from these prices to be drawn.
 */
export function holdingLineWords(line: HoldingPriceLine, span: LineSpan, paid: { text: string; where: 'on' | 'above' | 'below' } | null, sample = false): string[] {
  const words = [`${over(span, sample)}, to ${dayOfWeekWords(line.days[line.days.length - 1]!)}${line.open ? ' so far' : ''}.`];
  const from = dayOfWeekWords(line.days[0]!);
  if (line.late === 'bought') {
    const who = sample ? 'it was bought' : 'you bought';
    const near = line.bought === null || line.bought === line.days[0] ? `the day ${who}`
      : `the ${line.days[0]! > line.bought ? 'first price after' : 'last price before'} ${who} on ${dayOfWeekWords(line.bought)}`;
    words.push(`The line starts on ${from}, ${near}.`);
  }
  if (line.late === 'listed') words.push(`The line starts on ${from}, the first price Lyra holds.`);
  if (paid && paid.where !== 'on') words.push(`The price ${sample ? 'paid' : 'you paid'}, ${paid.text}, is ${paid.where} this chart.`);
  return words;
}

/** What a screen reader hears for the chart: the period, both ends with their days, the dashed line and the marks. */
export function holdingLineLabel(symbol: string, currency: string, line: HoldingPriceLine, span: LineSpan, paid: string | null, marks: HoldingLineMark[], sample = false): string {
  const last = line.prices.length - 1;
  const ends = `from ${formatSharePrice(line.prices[0]!, currency)} on ${dayWords(line.days[0]!)} to ${formatSharePrice(line.prices[last]!, currency)} on ${dayWords(line.days[last]!)}`;
  const count = (kind: HoldingLineMark['kind'], one: string, many: string) => {
    const found = marks.filter((mark) => mark.kind === kind).length;
    return found === 0 ? null : `${found} ${found === 1 ? one : many}`;
  };
  const marked = [count('buy', 'purchase', 'purchases'), count('sell', 'sale', 'sales'), count('dividend', 'dividend', 'dividends')].filter(Boolean);
  return [
    `${symbol} ${over(span, sample).toLowerCase()}, ${ends}`,
    paid ? `the dashed line is the price ${sample ? 'paid' : 'you paid'}, ${paid}` : null,
    marked.length > 0 ? `marks for ${marked.join(', ')}` : null,
  ].filter(Boolean).join('; ');
}

const NOT_DRAWN = 'So no line is drawn.';
const NO_DATE = 'No purchase date is saved for this holding.';
const OTHER_PERIODS = 'The other periods need no date.';
const NO_LINE: Record<Exclude<NotInLine, 'new'>, { yours: string[]; sample?: string[] }> = {
  closes: { yours: ['The daily prices could not be read just now.', NOT_DRAWN] },
  price: { yours: ['This share has no price yet.', NOT_DRAWN] },
  rate: { yours: ['The exchange rate could not be read just now.', NOT_DRAWN] },
  unclear: { yours: ['The share count is unclear after a split.', NOT_DRAWN] },
  date: { yours: [NO_DATE, 'Add it to see the line since you bought.', OTHER_PERIODS], sample: [NO_DATE, OTHER_PERIODS] },
  checking: {
    yours: ['Lyra is checking for a share split.', 'The line since you bought is drawn once that is done.'],
    sample: ['Lyra is checking for a share split.', 'The line since it was bought is drawn once that is done.'],
  },
  split: {
    yours: ['A share split could not be checked.', 'So the line since you bought is not drawn.'],
    sample: ['A share split could not be checked.', 'So the line since it was bought is not drawn.'],
  },
  cost: { yours: ['No cost is saved for this holding.', NOT_DRAWN] },
  early: {
    yours: ['You bought before the daily prices Lyra holds begin.', 'The year still has a line.'],
    sample: ['It was bought before the daily prices Lyra holds begin.', 'The year still has a line.'],
  },
};

/** In the chart's place for a company Lyra no longer covers, whatever the reason above: no price is on its way. */
export const NO_LONGER_COVERED = ['This company is no longer covered.', NOT_DRAWN];

/** In the chart's place, one sentence each: why this holding has no line over the period. `sample` never says "you". */
export function noHoldingLineWords(why: NotInLine, span: LineSpan, sample = false): string[] {
  if (why !== 'new') return (sample ? NO_LINE[why].sample : null) ?? NO_LINE[why].yours;
  return span === 'Bought' ? ['Bought too recently for a line.', 'It needs a few days of prices.'] : ['There are too few days of prices for a line over this period.'];
}
