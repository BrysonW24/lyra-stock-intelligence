/**
 * Why a pretend buy was made (paper_trade_ideas, migration 134). The reader's part is where the idea came
 * from, their own reason, their stop and their target. The price, score and index are Lyra's part: a
 * signed-in account has no right to write those columns, so they are written here with the server's own
 * client, from Lyra's own reading, and never from anything the browser sent.
 */
import { z } from 'zod';
import { getDashboardData } from '@/lib/data';
import { tradingCurrency } from '@/lib/fx';
import { markPrice } from '@/lib/mark-price';
import { readDayBars } from '@/lib/market/day-bars';
import { priceDayOf } from '@/lib/price-as-of';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { cleanBars } from '@/lib/world/compute';
import { fetchDailyBars } from '@/lib/world/fetch';
import type { PaperFill } from './paper-bot';

/** The same list and limits as the table's own rules. Anything else in the request is refused, not ignored. */
export const PaperIdeaInput = z
  .object({
    cameFrom: z.enum(['stock_page', 'radar', 'small_caps', 'ask', 'message', 'plan', 'own_idea', 'goal_card']),
    reason: z.string().trim().max(300).optional(),
    stopPrice: z.number().positive().finite().optional(),
    targetPrice: z.number().positive().finite().optional(),
  })
  .strict();
export type PaperIdea = z.infer<typeof PaperIdeaInput>;

/** The idea as save_paper_fill takes it. */
export function ideaForSave(idea: PaperIdea): Record<string, unknown> {
  return { came_from: idea.cameFrom, reason: idea.reason || null, stop_price: idea.stopPrice ?? null, target_price: idea.targetPrice ?? null };
}

/** What a name is measured against: STW for Australian shares, and QQQ for American ones, as in Track Record. */
export function indexFor(symbol: string): 'STW.AX' | 'QQQ' | null {
  const currency = tradingCurrency(symbol);
  return currency === 'AUD' ? 'STW.AX' : currency === 'USD' ? 'QQQ' : null;
}

/**
 * The index fund's price on the day the share's own price is from, so both are measured over the same days: from
 * the scan where Lyra scans the fund, else that day's close. Null when neither has that day.
 */
async function indexPriceOn(day: string, symbol: string, atOpen = false): Promise<number | null> {
  // A waiting order that traded as the day opened is set against the fund's own open. Its close would count hours the
  // shares were not held for, or leave out hours they were, so with no open it is not known.
  if (atOpen) {
    const bars = await readDayBars(symbol, '1y');
    return bars.status === 'read' ? bars.days.find((one) => one.date === day)?.range?.open ?? null : null;
  }
  const data = await getDashboardData();
  const row = data.signals.find((signal) => signal.symbol === symbol);
  const scanned = markPrice(row);
  if (row && scanned > 0 && priceDayOf(row) === day) return scanned;
  const bars = await fetchDailyBars(symbol);
  const { closes, days } = bars ? cleanBars(bars) : { closes: [], days: [] };
  return closes[days.indexOf(day)] ?? null;
}

/**
 * The index fund's price when a pretend trade is sold, so its result can be set against the index for the
 * same days. `priceDay` is the day the sale's own price is from. Written the same way as the rest of Lyra's
 * part, and a failure never undoes the sale. A trade with no index price from its buy is left alone.
 */
export async function noteIndexAtSale(input: { tradeIds: string[]; userId: string; symbol: string; priceDay: string | null; /** It sold as that day opened. */ atOpen?: boolean }): Promise<void> {
  const index = indexFor(input.symbol);
  if (!index || !input.priceDay || input.tradeIds.length === 0) return;
  try {
    const service = createSupabaseServiceClient();
    const at = service ? await indexPriceOn(input.priceDay, index, input.atOpen) : null;
    if (!service || !at) return;
    const { error } = await service
      .from('paper_trade_ideas')
      .update({ index_exit_price: at })
      .in('paper_trade_id', input.tradeIds)
      .eq('user_id', input.userId)
      .eq('index_symbol', index)
      .not('index_entry_price', 'is', null);
    if (error) console.warn(JSON.stringify({ event: 'lyra.paper_idea_index_at_sale_failed', code: error.code ?? 'unknown' }));
  } catch {
    console.warn(JSON.stringify({ event: 'lyra.paper_idea_index_at_sale_failed', code: 'threw' }));
  }
}

/**
 * When part of one buy is sold, the shares sold are a new closed trade and the idea stays with the rest. This joins
 * the two and keeps the index fund's price at that sale (paper_part_sales, migration 170). `orderId` is the sale's own
 * id and `ideaTradeId` the buy it took part of; `soldInFull` are the buys the same sale closed whole. A price that
 * could not be read is kept as null. Never throws: a failure never undoes the sale.
 */
export async function notePartSale(input: { orderId: string; ideaTradeId: string; soldInFull: string[]; userId: string; symbol: string; priceDay: string | null }): Promise<void> {
  const failed = (code: string) => console.warn(JSON.stringify({ event: 'lyra.paper_part_sale_failed', code }));
  const index = indexFor(input.symbol);
  if (!index || !input.priceDay) return;
  try {
    const service = createSupabaseServiceClient();
    if (!service) return;
    const { data: idea, error: ideaError } = await service.from('paper_trade_ideas').select('index_symbol').eq('paper_trade_id', input.ideaTradeId).eq('user_id', input.userId).maybeSingle();
    if (ideaError) return failed(ideaError.code ?? 'unknown');
    if (!idea) return;
    // The sale and the trades it closed carry the same instant, and it splits one buy at most.
    const { data: order, error: orderError } = await service.from('paper_orders').select('filled_at').eq('id', input.orderId).eq('user_id', input.userId).maybeSingle();
    if (orderError || !order?.filled_at) return failed(orderError?.code ?? 'no_order');
    const { data: closed, error: closedError } = await service.from('paper_trades').select('id').eq('user_id', input.userId).eq('symbol', input.symbol).eq('exit_time', order.filled_at).eq('exit_reason', 'manual_close');
    const sold = (closed ?? []).filter((row) => !input.soldInFull.includes(String(row.id)));
    if (closedError || sold.length !== 1) return failed(closedError?.code ?? 'no_sold_part');
    const at = idea.index_symbol === index ? await indexPriceOn(input.priceDay, index).catch(() => null) : null;
    const { error } = await service.from('paper_part_sales').insert([{ paper_trade_id: sold[0]!.id, idea_trade_id: input.ideaTradeId, user_id: input.userId, index_exit_price: at }]);
    if (error) failed(error.code ?? 'unknown');
  } catch {
    failed('threw');
  }
}

/**
 * Write Lyra's part beside the reader's. The trade and the idea are already kept, so a failure here never
 * undoes them and is not told as one: the columns stay empty, which reads as "not known".
 */
export async function noteLyrasReading(input: { tradeId: string; userId: string; fill: PaperFill; signal: Record<string, unknown> | null | undefined; /** When it was bought, for a waiting order that is saved on a later day. */ boughtAt?: string; /** It was bought as that day opened. */ atOpen?: boolean }): Promise<void> {
  try {
    const service = createSupabaseServiceClient();
    if (!service) return;
    const index = indexFor(input.fill.symbol);
    const priceDay = input.signal?.priceDay;
    const at = index && typeof priceDay === 'string' ? await indexPriceOn(priceDay, index, input.atOpen).catch(() => null) : null;
    const score = input.signal?.score;
    const status = input.signal?.status;
    const { error } = await service
      .from('paper_trade_ideas')
      .update({
        currency: tradingCurrency(input.fill.symbol),
        entry_price: input.fill.fillPrice,
        score_at_entry: typeof score === 'number' ? score : null,
        status_at_entry: typeof status === 'string' ? status : null,
        index_symbol: index,
        index_entry_price: at,
        ...(input.boughtAt ? { bought_at: input.boughtAt } : {}),
      })
      .eq('paper_trade_id', input.tradeId)
      .eq('user_id', input.userId);
    if (error) console.warn(JSON.stringify({ event: 'lyra.paper_idea_reading_failed', code: error.code ?? 'unknown' }));
  } catch {
    console.warn(JSON.stringify({ event: 'lyra.paper_idea_reading_failed', code: 'threw' }));
  }
}
