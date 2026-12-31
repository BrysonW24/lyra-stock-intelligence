/**
 * "What if you sold some?" for one holding (holding-what-if-sell-v3.html). Pure: what a sale of a tenth, a fifth or a
 * half would free, the gain before tax, where the 12 month date sits, the name's share of the book before and after
 * against the reader's limit, and where the price has been over the year. Every figure is from the reader's own
 * shares, cost and purchase day and the price the holding's row shows. It is a what-if: nothing is placed, and no line
 * here says to sell.
 */
import { anniversaryOf, cgtRuleLines, cgtStatusFor } from '@/lib/cgt';
import { formatShares, formatSharePrice, formatWholeMoney } from '@/lib/format';
import { dayOfWeekWords } from '@/lib/portfolio-first-card';
import { convert, costOf, currencyOf, hasCost, isPriced } from '@/lib/portfolio-totals';
import type { OneNameLimit } from '@/lib/size-limit';
import { dayWords } from '@/lib/track-record';
import { checkTrade } from '@/lib/trade-check';
import type { PortfolioHolding } from '@/types/scanner';

/** The parts of a holding the switch offers, in percent. */
export const SELL_PARTS = [10, 20, 50] as const;
export type SellPart = (typeof SELL_PARTS)[number];

export interface SellSum {
  /** Shares in the sale. Whole shares for a holding of whole shares, and never fewer than one. */
  shares: number;
  /** The price a share, as the holding's row shows it. */
  price: number;
  /** Shares times price, before any fee to sell. */
  freed: number;
  /** Before tax, on what a share cost with buying fees. Null where no cost is saved. */
  gain: number | null;
}

/** Why no what-if can be worked out for a holding. */
export type NoSellSum = 'price' | 'split';

/** What one share of this holding cost, buying fees included, as its row's gain is measured. Null with no cost saved. */
function paidEach(holding: PortfolioHolding): { price: number; fees: boolean } | null {
  if (!hasCost(holding) || !(holding.quantity > 0)) return null;
  return { price: costOf(holding) / holding.quantity, fees: (holding.brokerageFee ?? 0) > 0 };
}

/**
 * The sale of one part of a holding at the price its row shows. A holding of whole shares sells whole shares, so the
 * words give the count and not the percent. With no price, or a share count a split left in doubt, there is no sum.
 */
export function sellSum(holding: PortfolioHolding, part: SellPart): { sum: SellSum; why: null } | { sum: null; why: NoSellSum } {
  if (holding.splitCheck || holding.splitUnclear) return { sum: null, why: 'split' };
  const held = holding.quantity;
  const price = holding.currentPrice;
  if (!isPriced(holding) || !(held > 0) || !Number.isFinite(price) || !(price > 0)) return { sum: null, why: 'price' };
  const exact = (held * part) / 100;
  const shares = Number.isInteger(held) ? Math.min(held, Math.max(1, Math.round(exact))) : exact;
  const paid = paidEach(holding);
  return { sum: { shares, price, freed: shares * price, gain: paid ? shares * (price - paid.price) : null }, why: null };
}

export interface SellWords {
  /** "42 of your shares, at A$158.20" */
  shares: string;
  /** The two figures side by side: what is freed, then the gain or the loss. */
  tiles: [{ label: string; figure: string }, { label: string; figure: string }];
}

/** The sum in words and figures. A loss is named a loss, with no minus sign to miss. */
export function sellWords(holding: PortfolioHolding, sum: SellSum): SellWords {
  const currency = currencyOf(holding);
  const gain = sum.gain === null ? { label: 'Gain', figure: 'Not known' }
    : sum.gain < 0 ? { label: 'Loss, before tax', figure: formatWholeMoney(-sum.gain, currency) }
    : { label: 'Gain, before tax', figure: formatWholeMoney(sum.gain, currency) };
  return {
    shares: `${formatShares(sum.shares)} of your shares, at ${formatSharePrice(sum.price, currency)}`,
    tiles: [{ label: 'Freed', figure: formatWholeMoney(sum.freed, currency) }, gain],
  };
}

export interface TaxDate {
  /** When 12 months are held, one sentence. */
  words: string;
  /** How much of the 12 months is behind the reader, from 0 to 1. */
  share: number;
  /** The purchase day and the day 12 months on, for the two ends of the bar. */
  from: string;
  to: string;
  /** What a screen reader hears for the bar. */
  label: string;
  /** What 12 months means for these shares, in the words Lyra uses wherever it states the rule (`cgtRuleLines`). */
  rule: [string, string];
}

/**
 * Where a holding sits against its 12 month date. Null with no purchase day, or one after today: it is never guessed.
 * It says where the date is and what the rule is, and never whether a discount applies to this reader's gain.
 */
export function taxDate(purchaseDate: string | null | undefined, todayIso: string): TaxDate | null {
  const status = cgtStatusFor(purchaseDate, todayIso);
  if (!status || !purchaseDate) return null;
  const bought = purchaseDate.slice(0, 10);
  const on = anniversaryOf(bought);
  const day = `${dayOfWeekWords(on)} ${on.slice(0, 4)}`;
  const away = status.daysToAnniversary;
  const words = away > 1 ? `12 months held on ${day}, ${away} days away.`
    : away === 1 ? `12 months held on ${day}, 1 day away.`
    : away === 0 ? `The 12 month date is today, ${day}.`
    : `12 months were held on ${day}.`;
  const whole = status.heldDays + Math.max(0, away);
  const from = dayWords(bought);
  const to = dayWords(on);
  return {
    words,
    share: away <= 0 ? 1 : whole > 0 ? status.heldDays / whole : 0,
    from,
    to,
    label: away > 0 ? `Bought ${from}, 12 months held on ${to}, ${status.heldDays} of ${whole} days gone` : `Bought ${from}, 12 months held on ${to}`,
    rule: cgtRuleLines(bought),
  };
}

/** The reader's whole book, as the trade check reads it: every holding, their own currency, and the rate between the two. */
export interface SellBook {
  holdings: PortfolioHolding[];
  base: 'AUD' | 'USD';
  audPerUsd: number | null;
}

export interface OneShare {
  /** The name's share of the shares held, in percent, now and after the sale. */
  now: number;
  after: number;
  /** No invested value left: null. A tie for largest: no single symbol. */
  largestAfter: { symbol: string | null; pct: number } | null;
  limit: OneNameLimit;
  /** The percent the full width of a bar stands for: twice the limit, or the name's own share where it is past that. */
  scale: number;
  /** A holding in another currency than the reader's own was counted at the exchange rate. */
  converted: boolean;
}

/**
 * The name's share of the shares held, now and after the sale, against the reader's limit for one name. Worked out by
 * the trade check (`checkTrade`), so this page and "Check a trade first" give one answer for one sale: a share of the
 * shares held, cash left out, every lot of the name together. Null where the book cannot be valued in full.
 */
export function oneShareAfter(holding: PortfolioHolding, sum: SellSum, book: SellBook, limit: OneNameLimit, todayIso: string): OneShare | null {
  const { share } = checkTrade({ side: 'sell', symbol: holding.symbol, shares: sum.shares, price: sum.price, ...book, today: todayIso, limitPct: limit.pct });
  if (!share || book.holdings.some((lot) => lot.splitUnclear)) return null;

  // The trade check already values every lot of the selected name at the sale price. Divide the remaining
  // percentage among the other names by their unchanged values. Neither the proceeds nor any cash are shares.
  const selected = holding.symbol.trim().toUpperCase();
  const fx = book.audPerUsd ? { usdPer: { AUD: 1 / book.audPerUsd }, asOf: '' } : null;
  const others = new Map<string, number>();
  let totalOthers = 0;
  for (const lot of book.holdings) {
    const name = lot.symbol.toUpperCase();
    if (name === selected) continue;
    const value = convert(lot.marketValue, currencyOf(lot), book.base, fx);
    if (value === null || !Number.isFinite(value)) return null;
    others.set(name, (others.get(name) ?? 0) + value);
    totalOthers += value;
  }
  let largestAfter: OneShare['largestAfter'] = share.afterPct > 0 ? { symbol: selected, pct: share.afterPct } : null;
  if (totalOthers > 0) {
    for (const [symbol, value] of others) {
      const pct = (value / totalOthers) * (100 - share.afterPct);
      if (!largestAfter || pct > largestAfter.pct + 1e-9) largestAfter = { symbol, pct };
      else if (Math.abs(pct - largestAfter.pct) < 1e-9) largestAfter = { symbol: null, pct };
    }
  }
  return {
    largestAfter,
    now: share.beforePct,
    after: share.afterPct,
    limit,
    scale: Math.max(limit.pct * 2, share.beforePct),
    converted: book.holdings.some((one) => currencyOf(one) !== book.base),
  };
}

/** Said in the bars' place when the book cannot be valued in full, as the trade check says it. */
export const NO_SHARE_LINE = 'One of your holdings has no checked price or exchange rate, so its share cannot be worked out.';

export interface OneShareWords {
  /** "38% · limit 25%" */
  now: string;
  after: string;
  /** Whose limit the mark on the bars is. */
  key: string;
  /** What a screen reader hears for each bar. */
  nowLabel: string;
  afterLabel: string;
  /** Under the bars, one sentence each. */
  lines: string[];
}

export function oneShareWords(symbol: string, share: OneShare): OneShareWords {
  const limit = `limit ${share.limit.pct}%`;
  const now = `${Math.round(share.now)}%`;
  const after = `${Math.round(share.after)}%`;
  const largest = share.largestAfter;
  const other = largest && largest.symbol !== symbol.toUpperCase()
    ? largest.symbol ? `${largest.symbol} would be your largest holding at ${Math.round(largest.pct)}%.`
      : `Your largest holdings would each be ${Math.round(largest.pct)}%.`
    : null;
  return {
    now: `${now} · ${limit}`,
    after: `${after} · ${limit}`,
    key: share.limit.own ? 'Your limit' : 'Lyra’s usual limit',
    nowLabel: `${symbol} is ${now} of the shares you hold now, against a limit of ${share.limit.pct}%`,
    afterLabel: `${symbol} would be ${after} of the shares you hold after the sale, against a limit of ${share.limit.pct}%`,
    lines: [
      ...(other ? [other] : []),
      'These percentages exclude cash, including the sale proceeds.',
      ...(share.limit.own ? [] : [`Lyra has no limit of yours here, so its usual ${share.limit.pct}% is drawn.`]),
    ],
  };
}

type Series = { dates: string[]; closes: number[]; lastDayFinished?: boolean };

export interface PriceLevels {
  /** The year drawn: its days, oldest first, and the close on each. */
  days: string[];
  closes: number[];
  /** The highest close of the year, the last day it closed there, and on how many days. */
  high: { price: number; day: string; times: number };
  /** The average of the last 50 closes, and for how many closes in a row the price has been on one side of it. */
  line50: { price: number; side: 'above' | 'below' | 'on'; days: number; more: boolean } | null;
}

const YEAR_DAYS = 365;
const LINE_DAYS = 50;

/**
 * Where the price has been over the last year: its highest close and its 50-day line, read by code from the daily
 * closes. A day still trading has no close yet, so it is left out. Null with fewer than two closes. These are places
 * the price has been, and say nothing of where it will go.
 */
export function priceLevels(read: Series | null | undefined): PriceLevels | null {
  if (!read || read.dates.length !== read.closes.length) return null;
  const open = read.lastDayFinished === false;
  const series = open ? { dates: read.dates.slice(0, -1), closes: read.closes.slice(0, -1) } : read;
  if (series.closes.length < 2) return null;
  const last = series.dates[series.dates.length - 1]!;
  const start = new Date(Date.parse(`${last}T00:00:00Z`) - YEAR_DAYS * 86_400_000).toISOString().slice(0, 10);
  const first = series.dates.findIndex((day) => day >= start);
  const days = series.dates.slice(first);
  const closes = series.closes.slice(first);
  if (closes.length < 2) return null;
  const top = Math.max(...closes);
  const reached = closes.flatMap((close, place) => (close === top ? [days[place]!] : []));
  const high = { price: top, day: reached[reached.length - 1]!, times: reached.length };

  const all = series.closes;
  const end = all.length - 1;
  if (end < LINE_DAYS - 1) return { days, closes, high, line50: null };
  /** The 50-day line on one day: the average of that close and the 49 before it. */
  const lineOn = (place: number) => all.slice(place - LINE_DAYS + 1, place + 1).reduce((sum, close) => sum + close, 0) / LINE_DAYS;
  const side = (place: number) => (all[place]! > lineOn(place) ? 'above' : all[place]! < lineOn(place) ? 'below' : 'on');
  const now = side(end);
  let run = 1;
  while (end - run >= LINE_DAYS - 1 && side(end - run) === now) run += 1;
  // The count stopped at the first day a 50-day line can be worked out, so the run may be longer than the closes held.
  return { days, closes, high, line50: { price: lineOn(end), side: now, days: run, more: end - run < LINE_DAYS - 1 } };
}

/**
 * The dashed lines and the name each has in the chart's margin: the high, the 50-day line, and the price paid where it
 * is near the year's prices.
 * Further off it would flatten the line, as on the name's own page, so it is not drawn and its row says so.
 */
export function drawnLevels(holding: PortfolioHolding, levels: PriceLevels): { lines: { price: number; name: string }[]; paidOff: boolean } {
  const low = Math.min(...levels.closes);
  const high = Math.max(...levels.closes);
  const reach = (high - low || high * 0.02) * 1.1;
  const paid = paidEach(holding);
  const near = paid !== null && paid.price >= low - reach && paid.price <= high + reach;
  return {
    lines: [
      { price: levels.high.price, name: 'High' },
      ...(levels.line50 ? [{ price: levels.line50.price, name: '50-day' }] : []),
      ...(paid && near ? [{ price: paid.price, name: 'Paid' }] : []),
    ],
    paidOff: paid !== null && !near,
  };
}

export interface LevelRow {
  /** "A$171.20: its highest close in 12 months" */
  name: string;
  second: string;
}

/** "11 Nov", and "11 Nov 2026" once that is not this year. */
const shortDay = (day: string, todayIso: string) => (day.slice(0, 4) === todayIso.slice(0, 4) ? dayWords(day).replace(/ \d{4}$/, '') : dayWords(day));

/** The rows under the chart, one a level: what it is, then one plain fact about it. The price paid is the reader's own. */
export function levelRows(holding: PortfolioHolding, levels: PriceLevels, todayIso: string): LevelRow[] {
  const currency = currencyOf(holding);
  const price = (value: number) => formatSharePrice(value, currency);
  const rows: LevelRow[] = [{
    name: `${price(levels.high.price)}: its highest close in 12 months`,
    second: levels.high.times === 1 ? `Reached once, on ${shortDay(levels.high.day, todayIso)}` : `Reached on ${levels.high.times} days, the last ${shortDay(levels.high.day, todayIso)}`,
  }];
  if (levels.line50) {
    const { side, days, more } = levels.line50;
    const count = `${more ? 'at least ' : ''}${days} day${days === 1 ? '' : 's'}`;
    rows.push({ name: `${price(levels.line50.price)}: its 50-day line`, second: side === 'on' ? 'The last close was on it' : `Price has closed ${side} it for ${count}` });
  }
  const paid = paidEach(holding);
  if (paid) {
    const day = holding.purchaseDate ? dayWords(holding.purchaseDate.slice(0, 10)) : 'No purchase day saved';
    rows.push({
      name: `${price(paid.price)}: the price you paid${paid.fees ? ', with fees' : ''}`,
      second: drawnLevels(holding, levels).paidOff ? `${day} · off this chart` : day,
    });
  }
  return rows;
}

/** What a screen reader hears for the levels chart. */
export function levelsLabel(symbol: string, currency: string, levels: PriceLevels): string {
  const price = (value: number) => formatSharePrice(value, currency);
  const end = levels.closes.length - 1;
  return [
    `${symbol} daily closes over the last year, from ${price(levels.closes[0]!)} on ${dayWords(levels.days[0]!)} to ${price(levels.closes[end]!)} on ${dayWords(levels.days[end]!)}`,
    `its highest close ${price(levels.high.price)} on ${dayWords(levels.high.day)}`,
    levels.line50 ? `its 50-day line ${price(levels.line50.price)}` : null,
  ].filter(Boolean).join('; ');
}
