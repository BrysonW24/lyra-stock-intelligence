/**
 * Keeping and reading what the reader wrote about a pretend trade (migration 172). Server only. `client` is always that
 * person's own, so row-level security holds every read and write to their rows, and `userId` comes from the checked
 * sign-in. Nothing here can change a row, touch a trade or send anything.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { exchangeOf } from '@/lib/market-calendar';
import { fetchAllRows } from '@/lib/supabase/paging';
import { CHANGES, type Change, type KeptReason, type KeptReview, type ReasonGiven, type ReviewGiven, type TradeNotesRead, type WrongIf } from './paper-reasons';
import { RESULT_DAYS, tradingDayAfter, type ResultDays } from './pretend-trades';

const REASONS = 'paper_trade_reasons';
const REVIEWS = 'paper_trade_reviews';

/** Only an absent table reads as "not kept here". Any other failure is a failed read. */
const NO_TABLE = new Set(['PGRST205', '42P01']);
const ALREADY = '23505';

/**
 * 'off': the tables are not there. 'no_trade': no such trade of theirs. `kept` is there only when one had been kept
 * before this save: that one stands, so the page shows it and never the words just sent.
 */
export type NoteSaved<Kept> = { saved: true; kept?: Kept } | { saved: false; why: 'off' | 'no_trade' | 'failed' };

/** Whether a reason can be kept with a trade here, so none is asked for and then lost. */
export async function reasonsKept(client: SupabaseClient): Promise<boolean> {
  try {
    const { error } = await client.from(REASONS).select('paper_trade_id').limit(1);
    return !error;
  } catch {
    return false;
  }
}

/** The days Lyra checks a trade, counted from the day it was bought. One past the end of the exchange's calendar is left out. */
export const daysToLook = (symbol: string, boughtOn: string): Array<{ days: ResultDays; on: string }> =>
  RESULT_DAYS.flatMap((days) => {
    const on = tradingDayAfter(boughtOn, days, exchangeOf(symbol));
    return on ? [{ days, on }] : [];
  });

/** The days the sheet offers, or null when a reason cannot be kept. */
export async function reasonDays(client: SupabaseClient | null, symbol: string, priceDay: string): Promise<Array<{ days: ResultDays; on: string }> | null> {
  return client && (await reasonsKept(client)) ? daysToLook(symbol, priceDay) : null;
}

const failure = (code: string | undefined): { saved: false; why: 'off' | 'failed' } => ({ saved: false, why: code && NO_TABLE.has(code) ? 'off' : 'failed' });

/** The reason for the trade an order became. Sent twice, as when an answer was lost, the first stands and is what comes back. */
export async function saveReason(client: SupabaseClient, userId: string, orderId: string, given: ReasonGiven): Promise<NoteSaved<KeptReason>> {
  const { data, error } = await client.from('paper_trades').select('id').eq('user_id', userId).eq('source_order_id', orderId).limit(1);
  if (error) return failure(undefined);
  const tradeId = (data as Array<{ id: string }> | null)?.[0]?.id;
  if (!tradeId) return { saved: false, why: 'no_trade' };
  const { error: refused } = await client.from(REASONS).insert({
    paper_trade_id: tradeId,
    user_id: userId,
    why: given.why ?? null,
    wrong_if: given.wrongIf ?? null,
    wrong_words: given.wrongWords ?? null,
    look_again_days: given.lookAgainDays ?? null,
  });
  if (!refused) return { saved: true };
  if (refused.code !== ALREADY) return failure(refused.code);
  const first = await readOne<ReasonRow>(client, REASONS, REASON_COLUMNS, userId, tradeId);
  return first ? { saved: true, kept: reasonOf(first) } : failure(undefined);
}

/** Which of these orders became a trade that has no reason kept with it. None when that could not be read. */
export async function ordersWithNoReason(client: SupabaseClient, userId: string, orderIds: string[]): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  try {
    const { data: trades, error } = await client.from('paper_trades').select('id, source_order_id').eq('user_id', userId).in('source_order_id', orderIds);
    const made = (trades ?? []) as Array<{ id: string; source_order_id: string }>;
    if (error || made.length === 0) return new Set();
    const { data: kept, error: unread } = await client.from(REASONS).select('paper_trade_id').eq('user_id', userId).in('paper_trade_id', made.map((trade) => trade.id));
    if (unread) return new Set();
    const withOne = new Set((kept as Array<{ paper_trade_id: string }> | null)?.map((reason) => reason.paper_trade_id));
    // An order sold in parts has a trade for each, and its reason is with one of them.
    const done = new Set(made.filter((trade) => withOne.has(trade.id)).map((trade) => trade.source_order_id));
    return new Set(made.map((trade) => trade.source_order_id).filter((id) => !done.has(id)));
  } catch {
    return new Set();
  }
}

export async function saveReview(client: SupabaseClient, userId: string, tradeId: string, given: ReviewGiven): Promise<NoteSaved<KeptReview>> {
  const { data, error } = await client.from('paper_trades').select('id').eq('user_id', userId).eq('id', tradeId).limit(1);
  if (error) return failure(undefined);
  if (!(data as unknown[] | null)?.length) return { saved: false, why: 'no_trade' };
  const { error: refused } = await client.from(REVIEWS).insert({ paper_trade_id: tradeId, user_id: userId, would_change: given.change, note: given.note ?? null });
  if (!refused) return { saved: true };
  if (refused.code !== ALREADY) return failure(refused.code);
  const first = await readOne<ReviewRow>(client, REVIEWS, REVIEW_COLUMNS, userId, tradeId);
  const kept = first && reviewOf(first);
  return kept ? { saved: true, kept } : failure(undefined);
}

interface ReasonRow {
  paper_trade_id: string;
  why: string | null;
  wrong_if: string | null;
  wrong_words: string | null;
  look_again_days: number | null;
  written_at: string;
}
interface ReviewRow {
  paper_trade_id: string;
  would_change: string;
  note: string | null;
  reviewed_at: string;
}

const REASON_COLUMNS = 'paper_trade_id, why, wrong_if, wrong_words, look_again_days, written_at';
const REVIEW_COLUMNS = 'paper_trade_id, would_change, note, reviewed_at';

const isChange = (value: string): value is Change => CHANGES.some((each) => each.value === value);
const reasonOf = (row: ReasonRow): KeptReason => ({
  why: row.why,
  wrongIf: row.wrong_if as WrongIf | null,
  wrongWords: row.wrong_words,
  lookAgainDays: RESULT_DAYS.find((days) => days === row.look_again_days) ?? null,
  writtenAt: row.written_at,
});
const reviewOf = (row: ReviewRow): KeptReview | null => (isChange(row.would_change) ? { change: row.would_change, note: row.note, reviewedAt: row.reviewed_at } : null);

async function readOne<T>(client: SupabaseClient, table: string, columns: string, userId: string, tradeId: string): Promise<T | null> {
  const { data, error } = await client.from(table).select(columns).eq('user_id', userId).eq('paper_trade_id', tradeId).limit(1);
  return error ? null : (data as unknown as T[] | null)?.[0] ?? null;
}

async function readAll<T>(client: SupabaseClient, table: string, columns: string, userId: string): Promise<T[] | 'off' | 'failed'> {
  let absent = false;
  const { rows, complete } = await fetchAllRows<T>(async (from, to) => {
    const { data, error } = await client.from(table).select(columns).eq('user_id', userId).order('paper_trade_id', { ascending: true }).range(from, to);
    if (error) absent = NO_TABLE.has(error.code);
    return { data: data as unknown as T[] | null, error };
  });
  return absent ? 'off' : complete ? rows : 'failed';
}

/** Everything one reader wrote. Part of it is never shown as all of it: either list unread is a failed read. */
export async function readTradeNotes(client: SupabaseClient, userId: string): Promise<TradeNotesRead> {
  try {
    const [reasons, reviews] = await Promise.all([
      readAll<ReasonRow>(client, REASONS, REASON_COLUMNS, userId),
      readAll<ReviewRow>(client, REVIEWS, REVIEW_COLUMNS, userId),
    ]);
    if (reasons === 'off' || reviews === 'off') return { state: 'off' };
    if (reasons === 'failed' || reviews === 'failed') return { state: 'failed' };
    return {
      state: 'ready',
      reasons: Object.fromEntries(reasons.map((row): [string, KeptReason] => [row.paper_trade_id, reasonOf(row)])),
      reviews: Object.fromEntries(
        reviews.flatMap((row): Array<[string, KeptReview]> => {
          const review = reviewOf(row);
          return review ? [[row.paper_trade_id, review]] : [];
        }),
      ),
    };
  } catch {
    return { state: 'failed' };
  }
}
