import { formatNumber, formatWholeMoney } from '@/lib/format';
import { standingOn } from '@/lib/goal';
import type { SavedGoal } from '@/lib/goal-input';
import type { GoalNow } from '@/lib/goal-now';
import { oneNameLimit, type OneNameLimit } from '@/lib/size-limit';

/**
 * What one share would mean for the reader's goal (mockups/goal-everything-v3.html): how much of all they have it would
 * be with their cash in it, what a fall that has happened would take off the whole, and where that leaves them on their
 * own path. Sums on their own figures and nothing else. It never says to buy, and never what a price will do.
 */

/** Where a limit sits on its bar: half way, so a figure up to twice the limit still shows how far past it is. */
export const LIMIT_AT = 0.5;

/** A fall that has happened. */
export interface PastFall {
  /** Percent, above zero. */
  pct: number;
  /** Whose it was and over how long, a sentence: "The worst of 212 setups like it, over 20 trading days." */
  source: string;
}

/** Said in the fall's place where no past fall was read. */
export const NO_PAST_FALL = 'Lyra has no past fall to show for this share.';

export interface GoalSize {
  symbol: string;
  cash: number;
  currency: string;
  /** With all their cash in this share, percent of everything they have. What they hold of it already is in it. */
  sharePct: number;
  /** They hold some of it now, and `sharePct` counts it. */
  holds: boolean;
  limit: OneNameLimit;
  fall: {
    pct: number;
    source: string;
    /** What that fall takes off everything they have, in percent. */
    dropPct: number;
    /** The deepest fall they said they would sit through. Null when they have not said. */
    limitPct: number | null;
    /** They did say, and it could not be read. */
    limitUnread: boolean;
    /** "That fall leaves you A$1,250 ahead of your path." Null where there is no path to stand on. */
    path: string | null;
  } | null;
}

/** Why the sums are not made. Each has its own words: none of them is "no risk". */
export type NoGoalSize = 'no_cash' | 'no_currency' | 'not_whole';

/** One decimal, and none when it is a whole number: "5.5%", "15%". A share above nothing is never written as 0%. */
export function sizePct(pct: number): string {
  const shown = Number(pct.toFixed(1));
  return shown === 0 && pct > 0 ? 'under 0.1%' : `${formatNumber(shown, Number.isInteger(shown) ? 0 : 1)}%`;
}

/** Over a limit as the two figures are written: 15.04% prints as 15%, so it is not over a limit of 15%. */
export const overLimit = (pct: number, limitPct: number): boolean => Number(pct.toFixed(1)) > Number(limitPct.toFixed(1));

function afterTheFall(goal: SavedGoal, now: GoalNow, left: number, today: string): string | null {
  if (goal.currency !== now.currency) return null;
  const { status, difference } = standingOn(goal, today, left);
  const money = formatWholeMoney(Math.abs(difference ?? 0), now.currency);
  if (status === 'ahead') return `That fall leaves you ${money} ahead of your path.`;
  if (status === 'behind') return `That fall leaves you ${money} behind your path.`;
  if (status === 'on_path') return 'That fall leaves you on your path.';
  return status === 'reached' ? 'That fall still leaves you at your goal.' : null;
}

export function goalSize({ symbol, goal, now, value, cash, maxPositionPct, fallLimit, fall, today }: {
  symbol: string;
  goal: SavedGoal;
  /** All they have today, added up as Home does (`goalNow`). */
  now: GoalNow;
  /** What they hold of this share today, in the same currency. 0 for none. */
  value: number;
  cash: number | null;
  maxPositionPct: number | null;
  fallLimit: { state: 'set'; pct: number } | { state: 'none' | 'unread' };
  fall: PastFall | null;
  today: string;
}): GoalSize | NoGoalSize {
  if (!now.currency) return 'no_currency';
  // A holding with no price is not in the total, so every share of it would be too big.
  if (now.uncounted || now.whole === false) return 'not_whole';
  if (cash === null || !(cash > 0) || !(now.amount > 0)) return 'no_cash';
  const inIt = value + cash;
  const lost = fall ? (inIt * fall.pct) / 100 : 0;
  return {
    symbol,
    cash,
    currency: now.currency,
    sharePct: (inIt / now.amount) * 100,
    holds: value > 0,
    limit: oneNameLimit(maxPositionPct),
    fall: fall && {
      ...fall,
      dropPct: (lost / now.amount) * 100,
      limitPct: fallLimit.state === 'set' ? fallLimit.pct : null,
      limitUnread: fallLimit.state === 'unread',
      path: afterTheFall(goal, now, now.amount - lost, today),
    },
  };
}

/** Each bar's name and figure, and the whole of it as a sentence for a screen reader. Ask's follow-ups use the share's. */
export function sizeWords({ cash, currency, sharePct, holds, limit, fall }: GoalSize) {
  const share = { name: `Your ${formatWholeMoney(cash, currency)} cash in this share`, figure: sizePct(sharePct) };
  const drop = fall && { name: `If it fell ${sizePct(fall.pct)}`, figure: sizePct(fall.dropPct) };
  return {
    share: { ...share, said: `${share.name}${holds ? ', with what you hold of it now' : ''}: ${share.figure} of everything you have, against ${limit.own ? 'your' : "Lyra's"} limit of ${sizePct(limit.pct)}.` },
    drop: drop && fall ? { ...drop, said: `${drop.name}: ${drop.figure} off everything you have${fall.limitPct === null ? '' : `, against your limit of ${sizePct(fall.limitPct)}`}.` } : null,
  };
}

/** How far along its bar a figure reaches when its limit is at `LIMIT_AT`. The bar ends at twice the limit. */
export const alongBar = (pct: number, limitPct: number): number => Math.min(1, (pct / limitPct) * LIMIT_AT);

/**
 * Ones to watch, against the reader's own limit. The list leaves out what they hold, so their cash would be the same share
 * of the whole in any of its names, and it is said once. Null without a limit of their own.
 */
export function watchSize({ cash, total, currency, whole, maxPositionPct }: { cash: number; total: number; currency: string; whole: boolean; maxPositionPct: number | null }): string[] | null {
  const limit = oneNameLimit(maxPositionPct);
  if (!limit.own || !whole || !currency || !(cash > 0) || !(total > 0)) return null;
  const pct = (cash / total) * 100;
  return [
    `Your ${formatWholeMoney(cash, currency)} cash in any one of these would be ${sizePct(pct)} of what you have.`,
    overLimit(pct, limit.pct) ? `That is over your ${sizePct(limit.pct)} limit.` : `That is inside your ${sizePct(limit.pct)} limit.`,
  ];
}
