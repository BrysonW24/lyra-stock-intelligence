/** What each practice position's tile prints and draws (practice-paper-bot-b-v3.html, "Open positions"). Pure: the kit's `HoldingTiles` draws it. */
import type { HoldingTile, SeriesSlot } from '@/components/ScreenKitCharts';
import { endedListing } from '@/lib/ended-listings';
import { noYear, withinTheWeek } from '@/lib/local-day';
import { dayOfWeekWords, signedPct } from '@/lib/portfolio-first-card';
import { listingOf } from '@/lib/price-as-of';
import type { HeldLine } from '@/lib/trading/account-line';
import { sharePrice } from './paper-money-words';
import type { Account, AccountPosition } from './paper-bot-types';

/** Under this many closes there is no line, as on Portfolio: two closes a hair apart would draw as a climb. */
const LEAST = 5;
/** The price paid, from the buys and from the account's own average, is one figure. Further apart than this, a split sits between them. */
const SAME = 0.02;

const tone = (value: number): HoldingTile['sinceTone'] => (Math.abs(value) < 0.05 ? 'flat' : value > 0 ? 'up' : 'down');

/** The session a position's price is from. Null when the page cannot say. */
export function pricedOn(position: AccountPosition, sessions: Account['priceSessions']): { day: string; open: boolean } | null {
  if (position.priceMissing) return null;
  if (position.oldPriceDay) return { day: position.oldPriceDay, open: false };
  const own = sessions?.find(({ market }) => market === listingOf(position.symbol).sessions);
  if (position.priceDay) return { day: position.priceDay, open: own?.open === true && own.day === position.priceDay };
  return own?.day && !own.oldest && !own.undated ? { day: own.day, open: own.open } : null;
}

/** The share since it was bought, in percent from the price paid, ending on the price the page shows; and that price against the close before it. */
function drawn(position: AccountPosition, held: HeldLine | undefined, on: { day: string } | null) {
  if (!held || !on) return null;
  const shares = held.buys.reduce((sum, { quantity }) => sum + quantity, 0);
  const paid = held.buys.reduce((sum, { quantity, price }) => sum + quantity * price, 0) / shares;
  if (!(Math.abs(paid / position.avgEntryPrice - 1) <= SAME)) return null;
  const before = held.dates.filter((day) => day < on.day).length;
  // Its price is from the day it was bought, or an earlier one: there is no time to draw yet.
  if (before === 0) return { values: [], days: null, move: null };
  const closes = [...held.closes.slice(0, before), position.currentPrice];
  return {
    values: closes.map((close) => (close / position.avgEntryPrice - 1) * 100),
    days: { from: held.dates[0]!, to: on.day },
    move: (position.currentPrice / held.closes[before - 1]! - 1) * 100,
  };
}

/** "today" while its session is open, then "on Wed", or the date alone once it is a week old: a tile is about 15 letters wide. */
const when = ({ day, open }: { day: string; open: boolean }) => (open ? 'today' : withinTheWeek(day) ? `on ${dayOfWeekWords(day).split(' ')[0]}` : noYear(day));

export const heldAt = (position: AccountPosition) => `${position.quantity.toLocaleString('en-AU')} at ${sharePrice(position.avgEntryPrice, position.currency)}`;
/** "No price yet" says one is coming. For a company that was bought or changed its ticker, none is. */
export const unpricedWords = (position: AccountPosition) => (endedListing(position.symbol) ? 'Not priced' : position.splitsUnread ? 'Not known' : 'No price yet');

export function positionTile(position: AccountPosition, { sessions, held, reading = false, slot, onOpen }: {
  sessions: Account['priceSessions'];
  held: HeldLine | undefined;
  /** The daily closes are still being read, so a line may yet come. */
  reading?: boolean;
  slot: SeriesSlot;
  onOpen: () => void;
}): HoldingTile {
  const { symbol, avgEntryPrice, currentPrice, currency } = position;
  const base = { symbol, slot, onOpen, start: 0 };
  // With no price, or one that cannot be set against what was paid, there is no change to print.
  if (position.priceMissing) return { ...base, since: unpricedWords(position), sinceTone: 'flat', price: heldAt(position) };
  const since = (currentPrice / avgEntryPrice - 1) * 100;
  const on = pricedOn(position, sessions);
  const line = drawn(position, held, on);
  const move = line?.move ?? null;
  return {
    ...base,
    since: signedPct(since),
    sinceTone: tone(since),
    price: sharePrice(currentPrice, currency),
    ...(line?.days && line.values.length >= LEAST ? { values: line.values, days: line.days } : line ? { note: 'Too recent for a line' } : reading && on ? { reading } : {}),
    ...(move !== null && on ? { day: `${signedPct(move)} ${when(on)}`, dayTone: tone(move) } : on ? { day: on.open ? 'Price today' : `Price ${noYear(on.day)}` } : {}),
  };
}
