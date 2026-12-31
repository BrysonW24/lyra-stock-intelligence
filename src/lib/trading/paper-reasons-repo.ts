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

/** 'off': the tables are not there. 'no_trade': no such trade of theirs. */
export type NoteSaved = { saved: true } | { saved: false; why: 'off' | 'no_trade' | 'failed' };

/** The days the sheet offers, or null when a reason cannot be kept, so it is never asked for and then lost. */
export async function reasonDays(client: SupabaseClient | null, symbol: string, priceDay: string): Promise<Array<{ days: ResultDays; on: string }> | null> {
  if (!client) return null;
  try {
    const { error } = await client.from(REASONS).select('paper_trade_id').limit(1);
    if (error) return null;
    return RESULT_DAYS.flatMap((days) => {
      const on = tradingDayAfter(priceDay, days, exchangeOf(symbol));
      return on ? [{ days, on }] : [];
    });
  } catch {
    return null;
  }
}

const failure = (code: string | undefined): NoteSaved => ({ saved: false, why: code && NO_TABLE.has(code) ? 'off' : 'failed' });

/** The reason for the trade an order became. Sent twice, as when an answer was lost, the first stands and is a success. */
export async function saveReason(client: SupabaseClient, userId: string, orderId: string, given: ReasonGiven): Promise<NoteSaved> {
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
  return !refused || refused.code === ALREADY ? { saved: true } : failure(refused.code);
}

export async function saveReview(client: SupabaseClient, userId: string, tradeId: string, given: ReviewGiven): Promise<NoteSaved> {
  const { data, error } = await client.from('paper_trades').select('id').eq('user_id', userId).eq('id', tradeId).limit(1);
  if (error) return failure(undefined);
  if (!(data as unknown[] | null)?.length) return { saved: false, why: 'no_trade' };
  const { error: refused } = await client.from(REVIEWS).insert({ paper_trade_id: tradeId, user_id: userId, would_change: given.change, note: given.note ?? null });
  return !refused || refused.code === ALREADY ? { saved: true } : failure(refused.code);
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

const isChange = (value: string): value is Change => CHANGES.some((each) => each.value === value);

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
      readAll<ReasonRow>(client, REASONS, 'paper_trade_id, why, wrong_if, wrong_words, look_again_days, written_at', userId),
      readAll<ReviewRow>(client, REVIEWS, 'paper_trade_id, would_change, note, reviewed_at', userId),
    ]);
    if (reasons === 'off' || reviews === 'off') return { state: 'off' };
    if (reasons === 'failed' || reviews === 'failed') return { state: 'failed' };
    return {
      state: 'ready',
      reasons: Object.fromEntries(
        reasons.map((row): [string, KeptReason] => [
          row.paper_trade_id,
          {
            why: row.why,
            wrongIf: row.wrong_if as WrongIf | null,
            wrongWords: row.wrong_words,
            lookAgainDays: RESULT_DAYS.find((days) => days === row.look_again_days) ?? null,
            writtenAt: row.written_at,
          },
        ]),
      ),
      reviews: Object.fromEntries(
        reviews.flatMap((row): Array<[string, KeptReview]> => (isChange(row.would_change) ? [[row.paper_trade_id, { change: row.would_change, note: row.note, reviewedAt: row.reviewed_at }]] : [])),
      ),
    };
  } catch {
    return { state: 'failed' };
  }
}
