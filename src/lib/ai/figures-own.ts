/**
 * What Lyra can say with no model about the reader's own holdings and watchlist: what moved the portfolio, which
 * holding is at or past the stop or target they wrote, and how far each watched name is from its level. Ask suggests
 * all three. Every figure is one another page already shows: the day's sum is Portfolio's (`bookPicture`), a stop or
 * target and where the price stands against it are the card's, and a distance is the watchlist row's.
 */
import type { bookPicture } from '@/lib/ai/answer-pictures';
import type { CardHolding } from '@/lib/ai/context-card';
import type { TopicAnswer } from '@/lib/ai/figures-topics';
import { formatListingPrice } from '@/lib/format';
import { dayLabel } from '@/lib/local-day';
import { exchangeDayOf } from '@/lib/price-as-of';
import type { WatchlistRow } from '@/types/scanner';

const PORTFOLIO = { href: '/portfolio', label: 'Open your portfolio' };
const WATCHLIST = { href: '/watchlist', label: 'Open your watchlist' };
/** The most names written out one by one. The rest are counted. */
const MOST = 6;

const names = (rows: readonly { symbol: string }[]) => rows.map(({ symbol }) => symbol).join(', ');
const more = (count: number) => (count > 0 ? [`- ${count} more on the page.`] : []);

/** The day a price is from, on its own exchange. */
const onDay = (symbol: string, at?: string | null) => {
  const day = exchangeDayOf({ symbol, lastUpdated: at });
  return day ? ` on ${dayLabel(day)}` : ', the day not known';
};

/** The day in words, over the bars the answer already draws. */
export function dayAnswer(picture: ReturnType<typeof bookPicture>, why: boolean): TopicAnswer {
  if (!picture) return { lines: ["- No day's move could be read for your holdings, so there is no figure for the day."], link: PORTFOLIO };
  const [most] = picture.book.bars.filter((bar) => !bar.rest && !bar.plain).sort((a, b) => Math.abs(b.money) - Math.abs(a.money));
  return {
    lines: [
      `- Your portfolio: ${picture.pulse}.`,
      ...(most ? [`- ${most.name} moved it the most: ${most.text}.`] : []),
      ...(why ? ['- Lyra has the moves, not the reasons for them.'] : []),
    ],
    link: PORTFOLIO,
  };
}

const PLAN: Partial<Record<CardHolding['plan'], string>> = {
  at_or_below_stop: 'at or below your stop',
  at_or_above_target: 'at or above your target',
  inside: 'inside your plan',
};

/**
 * Each holding with a stop or target, those at or past one first. `holdings` is null when they could not be read. The
 * card reads only so many companies, so those of `held` it does not have are counted as not checked.
 */
export function planAnswer(holdings: readonly CardHolding[] | null, held: readonly string[] = []): TopicAnswer {
  if (!holdings) return { lines: ['- Your stops and targets could not be read just now, so nothing can be said about them.'], link: PORTFOLIO };
  if (!holdings.length) return { lines: ['- No holding is saved, so there is no stop or target to check.'], link: PORTFOLIO };
  const past = holdings.filter(({ plan }) => plan === 'at_or_below_stop' || plan === 'at_or_above_target');
  const inside = holdings.filter(({ plan }) => plan === 'inside');
  const rest = holdings.filter((holding) => !past.includes(holding) && !inside.includes(holding));
  const leftOut = rest.filter((holding) => holding.levelsLeftOut);
  const unpriced = rest.filter((holding) => !holding.levelsLeftOut && (holding.stop !== null || holding.target !== null));
  const none = rest.filter((holding) => !leftOut.includes(holding) && !unpriced.includes(holding));
  const checked = [...past, ...inside];
  const read = new Set(holdings.map(({ symbol }) => symbol.toUpperCase()));
  const unread = new Set(held.map((symbol) => symbol.toUpperCase()).filter((symbol) => !read.has(symbol))).size;
  const line = (holding: CardHolding) => {
    const figures = [
      holding.stop === null ? '' : `stop ${formatListingPrice(holding.stop, holding.symbol)}`,
      holding.target === null ? '' : `target ${formatListingPrice(holding.target, holding.symbol)}`,
      holding.price === null ? '' : `last close ${formatListingPrice(holding.price, holding.symbol)}${onDay(holding.symbol, holding.priceAsOf)}`,
    ].filter(Boolean);
    return `- ${holding.symbol}: ${PLAN[holding.plan]} (${figures.join(', ')}).`;
  };
  return {
    lines: [
      ...(checked.length && !past.length ? [checked.length === 1 ? '- The one holding checked is not at or past a stop or target.' : `- None of the ${checked.length} holdings checked is at or past a stop or target.`] : []),
      ...checked.slice(0, MOST).map(line),
      ...more(checked.length - MOST),
      ...(leftOut.length ? [`- Not checked, because of a share split: ${names(leftOut)}.`] : []),
      ...(unpriced.length ? [`- Not checked, with no recent price: ${names(unpriced)}.`] : []),
      ...(none.length ? [`- No stop or target saved: ${names(none)}.`] : []),
      ...(unread ? [`- ${unread} more ${unread === 1 ? 'holding was' : 'holdings were'} not checked.`] : []),
    ],
    link: PORTFOLIO,
  };
}

/** For a reader with no account here: what is kept on a device has no stop or target in it. */
export const NO_PLANS: TopicAnswer = { lines: ['- Lyra reads stops and targets from an account, and there is none to read here.'], link: PORTFOLIO };

const gap = (distance: number) => {
  if (distance === 0) return 'at your level';
  const size = Math.abs(distance);
  return `${size < 0.1 ? 'under 0.1' : size.toFixed(1)}% ${distance > 0 ? 'above' : 'below'} your level`;
};

/** How far each watched name is from the price level set on it, the closest first. */
export function levelsAnswer(rows: readonly WatchlistRow[]): TopicAnswer | null {
  if (!rows.length) return null;
  const unchecked = rows.filter((row) => row.levelUnchecked);
  const levelled = rows.filter((row) => !row.levelUnchecked && row.targetBuyZone !== null);
  const measured = levelled
    .filter((row) => row.scanned !== false && Number.isFinite(row.distanceToTarget) && Number.isFinite(row.currentPrice))
    .sort((a, b) => Math.abs(a.distanceToTarget) - Math.abs(b.distanceToTarget) || a.symbol.localeCompare(b.symbol));
  const unpriced = levelled.filter((row) => !measured.includes(row));
  const none = rows.filter((row) => !row.levelUnchecked && row.targetBuyZone === null);
  return {
    lines: [
      ...measured.slice(0, MOST).map((row) => `- ${row.symbol}: ${gap(row.distanceToTarget)} of ${formatListingPrice(row.targetBuyZone!, row.symbol)}, at ${formatListingPrice(row.currentPrice, row.symbol)}${onDay(row.symbol, row.priceAsOf)}.`),
      ...more(measured.length - MOST),
      ...(unchecked.length ? [`- Not checked, because of a share split: ${names(unchecked)}.`] : []),
      ...(unpriced.length ? [`- Not checked, with no price read: ${names(unpriced)}.`] : []),
      ...(none.length ? [`- No price level set: ${names(none)}.`] : []),
    ],
    link: WATCHLIST,
  };
}
