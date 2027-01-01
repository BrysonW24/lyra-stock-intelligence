/**
 * The reader's reason for a pretend buy, how it is checked, and their review once there is a result
 * (practice-why-boxes-v3.html; paper_trade_reasons and paper_trade_reviews, migration 172). Pure: safe in a page as
 * well as on the server.
 *
 * Every question can be skipped, and nothing is ever answered for the reader. What they wrote is kept as written. The
 * counts are counts: no average, no share of wins and no verdict on a reason, at any number of trades.
 */
import { z } from 'zod';
import { exchangeOf, isTradingDayOn } from '@/lib/market-calendar';
import type { TradePrices } from './did-it-pay-prices';
import { onePlace } from './did-it-pay';
import type { Move, PretendTrade, ResultDays } from './pretend-trades';
import { exchangeDay, plusDays } from './trade-splits';

export const WORDS_MAX = 300;

/** Every finished practice trade together. Reached from the end of the Trade log. */
export const REVIEW_PAGE = '/track-record/practice-review';

/** 'stop': it closes under the stop. 'fund': it trails the index fund. 'own': the reader's own words, which Lyra never checks. */
export type WrongIf = 'stop' | 'fund' | 'own';

/** What the reader would change, in the order drawn. */
export const CHANGES = [
  { value: 'nothing', label: 'Nothing' },
  { value: 'too_soon', label: 'Bought too soon' },
  { value: 'hurry', label: 'Sold in a hurry' },
  { value: 'crowd', label: 'Followed the crowd' },
  { value: 'luck', label: 'Bad luck' },
] as const;
export type Change = (typeof CHANGES)[number]['value'];
export const changeLabel = (change: Change): string => CHANGES.find((each) => each.value === change)?.label ?? 'Nothing';

const words = z.string().trim().min(1).max(WORDS_MAX);

/** The same limits as the table's own rules. Anything else in a request is refused, not ignored. */
export const ReasonInput = z
  .object({
    why: words.optional(),
    wrongIf: z.enum(['stop', 'fund', 'own']).optional(),
    wrongWords: words.optional(),
    lookAgainDays: z.union([z.literal(5), z.literal(20), z.literal(60)]).optional(),
  })
  .strict()
  .refine((reason) => (reason.wrongIf === 'own') === (reason.wrongWords !== undefined), 'Own words go with their own choice.')
  .refine((reason) => Boolean(reason.why || reason.wrongIf || reason.lookAgainDays), 'Nothing was answered.');
export type ReasonGiven = z.infer<typeof ReasonInput>;
/** A limit buy has no stop, so "It closes under" is never an answer to one. */
export const LimitReasonInput = ReasonInput.refine((reason) => reason.wrongIf !== 'stop', 'A limit buy has no stop.');

export const ReviewInput = z
  .object({ change: z.enum(['nothing', 'too_soon', 'hurry', 'crowd', 'luck']), note: words.optional() })
  .strict();
export type ReviewGiven = z.infer<typeof ReviewInput>;

/** A reason as kept. The time is the database's own. */
export interface KeptReason {
  why: string | null;
  wrongIf: WrongIf | null;
  wrongWords: string | null;
  lookAgainDays: ResultDays | null;
  writtenAt: string;
}
export interface KeptReview {
  change: Change;
  note: string | null;
  reviewedAt: string;
}
/** What the reader wrote about their trades, by the trade's id. */
export interface TradeNotes {
  reasons: Record<string, KeptReason>;
  reviews: Record<string, KeptReview>;
}

/** 'off': this copy of Lyra keeps none yet, so no page asks for one or says one is missing. */
export type TradeNotesRead = ({ state: 'ready' } & TradeNotes) | { state: 'off' } | { state: 'failed' } | { state: 'signed_out' };

/** The answers as they stand in the sheet, before anything is sent. */
export interface ReasonDraft {
  why: string;
  wrongIf: WrongIf | null;
  wrongWords: string;
  lookAgainDays: ResultDays | null;
}
export const NO_ANSWERS: ReasonDraft = { why: '', wrongIf: null, wrongWords: '', lookAgainDays: null };

/**
 * What a draft comes to, or null when every question was skipped. A stop that has since been taken out of its box takes
 * its choice with it, and own words that were chosen and never written are a question skipped.
 */
export function reasonGiven(draft: ReasonDraft, hasStop: boolean): ReasonGiven | null {
  const why = draft.why.trim();
  const own = draft.wrongWords.trim();
  const wrongIf = (draft.wrongIf === 'stop' && !hasStop) || (draft.wrongIf === 'own' && !own) ? null : draft.wrongIf;
  if (!why && !wrongIf && !draft.lookAgainDays) return null;
  return {
    ...(why ? { why } : {}),
    ...(wrongIf ? { wrongIf } : {}),
    ...(wrongIf === 'own' ? { wrongWords: own } : {}),
    ...(draft.lookAgainDays ? { lookAgainDays: draft.lookAgainDays } : {}),
  };
}

export const answersIn = (given: ReasonGiven | null): number => (given ? [given.why, given.wrongIf, given.lookAgainDays].filter(Boolean).length : 0);

/** "It closes under US$175.00". `stop` is that price in words, or null when none is kept. */
export function wrongIfWords(reason: Pick<ReasonGiven, 'wrongIf' | 'wrongWords'> | Pick<KeptReason, 'wrongIf' | 'wrongWords'>, stop: string | null): string | null {
  if (reason.wrongIf === 'stop') return stop ? `It closes under ${stop}` : 'It closes under your stop';
  if (reason.wrongIf === 'fund') return 'It trails the index fund';
  return reason.wrongIf === 'own' ? reason.wrongWords ?? null : null;
}

/** The end of a trade, for its review: the sale, or the check on the day the reader picked. */
export interface Finish {
  on: string;
  /** Null: a price is missing, so ahead or behind is not known. */
  move: Move | null;
  sold: boolean;
}

/** With no day picked, the last check is the end. */
const LAST_CHECK: ResultDays = 60;

/** Null until the trade is finished: sold, or the check on the reader's own day has been read. */
export function finishOf(trade: PretendTrade, reason: Pick<KeptReason, 'lookAgainDays'> | null): Finish | null {
  if (trade.sold) return { on: trade.sold.on, move: trade.sold.move, sold: true };
  const step = trade.steps.find(({ days }) => days === (reason?.lookAgainDays ?? LAST_CHECK));
  return step?.state === 'in' && step.dueOn ? { on: step.dueOn, move: step.move, sold: false } : null;
}

/** Calendar days after the finish before a review is called late: the nightly check can come a few days behind it (pretend-trades.ts). */
const LATE_AFTER_DAYS = 5;
export const reviewIsLate = (trade: Pick<PretendTrade, 'symbol'>, finish: Finish, now: Date): boolean =>
  exchangeDay(now, exchangeOf(trade.symbol)) > plusDays(finish.on, LATE_AFTER_DAYS);

/** Beside the index fund at the finish, on the one decimal place the pages print. */
export type Side = 'ahead' | 'behind' | 'neither';
export function sideAt(finish: Finish): Side {
  const { move } = finish;
  if (!move || move.indexPct === null) return 'neither';
  const [own, fund] = [onePlace(move.pct), onePlace(move.indexPct)];
  return own > fund ? 'ahead' : own < fund ? 'behind' : 'neither';
}

/** What became of "what would prove you wrong". Lyra never marks the reader's own words. */
export type WrongCheck =
  /** `close` is in the shares the trade was bought in, as the stop is. */
  | { found: 'under'; on: string; close: number }
  | { found: 'never_under'; on: string; lowest: number }
  /** To the finish, which can be before the page's own newest result. */
  | { found: 'trailed' | 'did_not_trail'; on: string; pct: number; fundPct: number }
  | { found: 'own_words' }
  /** Some day's price could not be read, so "never" cannot be said. */
  | { found: 'not_known' };

export function checkWrongIf(trade: PretendTrade, reason: KeptReason, finish: Finish, prices: Pick<TradePrices, 'share'> | null): WrongCheck | null {
  if (!reason.wrongIf) return null;
  if (reason.wrongIf === 'own') return { found: 'own_words' };
  if (reason.wrongIf === 'fund') {
    const { move } = finish;
    if (!move || move.indexPct === null) return { found: 'not_known' };
    const [pct, fundPct] = [onePlace(move.pct), onePlace(move.indexPct)];
    return { found: pct < fundPct ? 'trailed' : 'did_not_trail', on: finish.on, pct, fundPct };
  }
  const line = prices?.share;
  if (!trade.stop || !trade.boughtPrice || line?.state !== 'ready') return { found: 'not_known' };
  // The line is in today's shares and the stop is in the shares of the buy, so a split since is put back.
  const became = trade.boughtPrice / line.from.price;
  // The day of the sale is left out: its close came after the sale.
  const closes = line.points.filter(({ on }) => on > line.from.on && (finish.sold ? on < finish.on : on <= finish.on));
  const under = closes.find(({ price }) => price * became < trade.stop!.price);
  if (under) return { found: 'under', on: under.on, close: under.price * became };
  const read = new Set(closes.map(({ on }) => on));
  const exchange = exchangeOf(trade.symbol);
  const end = finish.sold ? plusDays(finish.on, -1) : finish.on;
  for (let day = plusDays(line.from.on, 1); day <= end; day = plusDays(day, 1)) {
    if (isTradingDayOn(day, exchange) && !read.has(day)) return { found: 'not_known' };
  }
  if (closes.length === 0) return { found: 'not_known' };
  const lowest = closes.reduce((low, each) => (each.price < low.price ? each : low));
  return { found: 'never_under', on: lowest.on, lowest: lowest.price * became };
}

export interface FinishedTrade {
  trade: PretendTrade;
  finish: Finish;
  side: Side;
  /** The first reason Lyra showed at the buy, or that there was none. */
  why: string;
  review: KeptReview | null;
}

/** One line of the review: its trades, those ahead of the fund first, as drawn. */
export interface ReviewGroup {
  /** What the address holds for it. It is one of Lyra's own words, never a stock and never the reader's. */
  key: string;
  name: string;
  trades: FinishedTrade[];
  ahead: number;
}
export interface PracticeReview {
  finished: FinishedTrade[];
  byReason: ReviewGroup[];
  byChange: ReviewGroup[];
}

export const OWN_IDEA = 'My own idea';
export const NOT_KEPT = 'No reason kept';
export const NOT_REVIEWED = 'not_reviewed';

/** A tag with its figure left off, so "Volume 2.1x usual" and "Volume 3x usual" are one reason and not two. */
const reasonName = (tag: string): string => (/^Volume\b/.test(tag) ? 'High volume' : tag);

const ORDER: Side[] = ['ahead', 'behind', 'neither'];

function group(key: string, name: string, trades: FinishedTrade[]): ReviewGroup {
  return { key, name, trades: [...trades].sort((a, b) => ORDER.indexOf(a.side) - ORDER.indexOf(b.side)), ahead: trades.filter(({ side }) => side === 'ahead').length };
}

/** Every finished trade, once in each list. A trade with no review yet is counted as that and never as "Nothing". */
export function practiceReview(trades: readonly PretendTrade[], notes: TradeNotes): PracticeReview {
  const finished = trades.flatMap((trade): FinishedTrade[] => {
    const finish = finishOf(trade, notes.reasons[trade.id] ?? null);
    // Null: kept from before Lyra kept its tags. That is not the reader's own idea, so it is not called one.
    const [tag] = trade.lyraReasons?.tags ?? [];
    const why = trade.lyraReasons === null ? NOT_KEPT : tag ? reasonName(tag) : OWN_IDEA;
    return finish ? [{ trade, finish, side: sideAt(finish), why, review: notes.reviews[trade.id] ?? null }] : [];
  });
  const most = (a: ReviewGroup, b: ReviewGroup) => b.trades.length - a.trades.length;
  const byReason = [...new Set(finished.map(({ why }) => why))].map((why) => group(why, why, finished.filter((each) => each.why === why))).sort(most);
  const byChange = CHANGES.map(({ value, label }) => group(value, label, finished.filter(({ review }) => review?.change === value)))
    .filter((each) => each.trades.length > 0)
    .sort(most);
  const waiting = finished.filter(({ review }) => review === null);
  return { finished, byReason, byChange: waiting.length ? [...byChange, group(NOT_REVIEWED, 'Not reviewed yet', waiting)] : byChange };
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** "9 finished trades". */
export const finishedWords = (count: number): string => `${count} finished trade${count === 1 ? '' : 's'}`;
/** A reason kept earlier, as the sheet holds one. */
export const givenOf = ({ why, wrongIf, wrongWords, lookAgainDays }: KeptReason): ReasonGiven => ({
  ...(why ? { why } : {}), ...(wrongIf ? { wrongIf } : {}), ...(wrongWords ? { wrongWords } : {}), ...(lookAgainDays ? { lookAgainDays } : {}),
});
export const sameReason = (a: ReasonGiven, b: ReasonGiven): boolean => a.why === b.why && a.wrongIf === b.wrongIf && a.wrongWords === b.wrongWords && a.lookAgainDays === b.lookAgainDays;

/** "Nine trades cannot show what works." It is as true of ninety: these are one person's own picks. */
export const cannotShow = (count: number): string => `${NUMBERS[count] ?? count} trade${count === 1 ? '' : 's'} cannot show what works.`;

/** The next day Lyra checks any trade, for a reader with nothing finished. Null when no day can be named. */
export function nextCheck(trades: readonly PretendTrade[]): { on: string; first: boolean } | null {
  const waiting = trades.flatMap(({ steps, sold }) => (sold ? [] : steps.filter(({ state, late, dueOn }) => state === 'due' && !late && dueOn !== null).slice(0, 1)));
  const on = waiting.map(({ dueOn }) => dueOn!).sort()[0];
  return on ? { on, first: trades.every(({ latest }) => latest === null) } : null;
}

/**
 * The practice trade to show under a real buy: the latest in the same stock that surely came before it. The practice day
 * is the exchange's and the real day is the reader's own, so a Tuesday in Sydney can still be Monday in New York. A
 * share from another market therefore needs a whole day between the two. It never says the practice caused the trade.
 */
export function practisedBefore(trades: readonly PretendTrade[], symbol: string, realDay: string): PretendTrade | null {
  const gapDays = exchangeOf(symbol) === 'ASX' ? 0 : 1;
  return trades.filter((trade) => trade.symbol === symbol && plusDays(trade.boughtOn, gapDays) < realDay).sort((a, b) => b.boughtOn.localeCompare(a.boughtOn))[0] ?? null;
}

/** Where a practice trade has got to: its sale, or Lyra's latest check. Null before the first result. */
export function practiceSoFar(trade: PretendTrade): { on: string; move: Move } | null {
  if (trade.sold) return trade.sold.move ? { on: trade.sold.on, move: trade.sold.move } : null;
  const step = trade.steps.filter(({ state }) => state === 'in').pop();
  return step?.dueOn && step.move ? { on: step.dueOn, move: step.move } : null;
}
