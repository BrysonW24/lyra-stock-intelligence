/**
 * A practice buy waits for the market to open, and is bought at the opening price (practice-next-open-v3.html). Every
 * pretend buy of a signed-in person comes here first, whichever screen or command it was made with, so none is filled
 * at a price that had already gone when it was made. It is settled with the other waiting orders (practice-orders.ts).
 *
 * Where the line cannot keep what the trade needs (migration 178 is not applied) this answers 'off' and nothing is
 * written: the buy is then filled at once, as before. On a site with no accounts it waits in the book the reader's own
 * browser sent (device-open-buys.ts). A visitor to a site with accounts has neither, so theirs never waits.
 */
import { createHash } from 'node:crypto';
import { exchangeOf } from '@/lib/market-calendar';
import { deviceBook } from './device-book';
import { addDeviceOrder, deviceOrder } from './device-open-buys';
import { nextOpen, type NextOpen } from './order-rules';
import { resolveWriter, getOrCreateAccount, getPaperAccountSummaryAuthAware, orderSaved, readPersistedSummary, type FillNotKept, type PaperWriter } from './paper-account-repo';
import type { PaperFill } from './paper-fills';
import type { PaperIdea } from './paper-idea';
import { currencyCostOn, isOverCash, practiceRoom } from './paper-money';
import type { ReasonGiven } from './paper-reasons';
import { keepPlaced, OPEN_TICKET } from './placed-buy';
import { exchangeDay } from './trade-splits';
import type { OrderIntent } from './types';
import { MOST_WAITING } from './waiting-orders';

/** The database has no such column, in either of the ways it is told. */
const NO_COLUMN = new Set(['PGRST204', '42703']);

/** Stands for the reader in an order's id where there are no accounts. */
const DEVICE = 'device';

/** The order's own id, worked out from the buy it was made for, so the same buy sent twice is one order. */
export function openBuyId(userId: string, intentId: string): string {
  const hex = createHash('sha256').update(`lyra-open-buy:${userId}:${intentId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Whether a buy made now would wait, so the screen can say so before it is pressed. 'off' only when nobody is signed in
 * or the database has no place for it: a read that failed is 'unread', and nothing is bought on it.
 */
export async function openBuysKept(): Promise<'waits' | 'off' | 'unread'> {
  try {
    const writer = await resolveWriter();
    if (!writer) return deviceBook() ? 'waits' : 'off';
    return writer === 'not_saved' ? 'unread' : await placeForOne(writer);
  } catch {
    return 'unread';
  }
}

async function placeForOne({ supabase }: PaperWriter): Promise<'waits' | 'off' | 'unread'> {
  const { error } = await supabase.from('paper_orders').select('placed').limit(1);
  return !error ? 'waits' : NO_COLUMN.has(error.code) ? 'off' : 'unread';
}

/** The order a buy became, and its status now. Null: there is none. */
export async function openBuyFor(intentId: string): Promise<{ id: string; status: string; placedAt: string } | null | 'unread'> {
  try {
    const writer = await resolveWriter();
    if (!writer && deviceBook()) {
      const kept = deviceOrder(openBuyId(DEVICE, intentId));
      return kept && { id: kept.id, status: kept.status, placedAt: kept.created_at };
    }
    if (!writer || writer === 'not_saved') return 'unread';
    const id = openBuyId(writer.userId, intentId);
    const { data, error } = await writer.supabase.from('paper_orders').select('id, status, created_at').eq('id', id).eq('user_id', writer.userId).maybeSingle();
    return error ? 'unread' : data ? { id, status: String(data.status), placedAt: String(data.created_at) } : null;
  } catch {
    return 'unread';
  }
}

/** Where a buy that waits is, and the open it waits for. */
export interface WaitsForOpen {
  id: string;
  opens: NextOpen;
}
export type OpenBuyPlaced = WaitsForOpen | 'off' | 'too_many' | FillNotKept;

/** The same buy sent twice. One that is over is never placed again, and never said to be waiting. */
const asPlaced = (order: { id: string; status: string; placedAt: string }, symbol: string, now: Date): OpenBuyPlaced =>
  order.status === 'open' ? { id: order.id, opens: nextOpen(symbol, order.placedAt, now) } : order.status === 'filled' ? 'already_filled' : 'not_saved';

/** The same, in the book the reader's browser sent. Only what its screens show is kept: a trade there holds no idea and no reading either. */
async function placeOnDevice({ intent, fill, price, priceDay }: { intent: OrderIntent; fill: PaperFill; price: number; priceDay?: string | null }, now: Date): Promise<OpenBuyPlaced> {
  const before = await openBuyFor(intent.id);
  if (before === 'unread') return 'not_saved';
  if (before) return asPlaced(before, fill.symbol, now);
  const summary = await getPaperAccountSummaryAuthAware();
  if (!summary) return 'not_saved';
  if ((summary.waiting?.length ?? 0) >= MOST_WAITING) return 'too_many';
  const room = await practiceRoom(summary, fill.symbol);
  if (!room) return 'no_rate';
  if (isOverCash(room, fill)) return 'over_cash';
  const score = intent.signalSnapshot?.score;
  const order = {
    id: openBuyId(DEVICE, intent.id), symbol: fill.symbol, quantity: fill.quantity, status: 'open' as const, filled_at: null, created_at: now.toISOString(),
    price, priceDay: priceDay ?? exchangeDay(now, exchangeOf(fill.symbol)), score: typeof score === 'number' ? score : null,
  };
  addDeviceOrder(order);
  return { id: order.id, opens: nextOpen(fill.symbol, order.created_at, now) };
}

/**
 * `fill` is what the shares would cost at `price`, the share's price now: about what is set aside. `signedIn`: someone
 * was when the request began, so if nobody is now their buy is not made as a visitor's would be. Never throws.
 */
export async function placeOpenBuy(input: { signedIn: boolean; intent: OrderIntent; fill: PaperFill; price: number; /** The day `price` is from. */ priceDay?: string | null; idea?: PaperIdea; reason?: ReasonGiven; now?: Date }): Promise<OpenBuyPlaced> {
  const { intent, fill, price, idea, reason } = input;
  const now = input.now ?? new Date();
  let sent = false;
  try {
    const writer = await resolveWriter();
    if (!writer) return input.signedIn ? 'not_saved' : deviceBook() ? await placeOnDevice(input, now) : 'off';
    if (writer === 'not_saved') return writer;
    const { supabase, userId } = writer;
    const kept = await placeForOne(writer);
    if (kept !== 'waits') return kept === 'off' ? kept : 'not_saved';
    const id = openBuyId(userId, intent.id);
    const before = await openBuyFor(intent.id);
    if (before === 'unread') return 'not_saved';
    if (before) return asPlaced(before, fill.symbol, now);
    // The same buy can have been filled at once a moment ago, before the column was there.
    const saved = await orderSaved(intent.id);
    if (saved) return saved === 'unread' ? 'not_saved' : 'already_filled';

    const account = await getOrCreateAccount(supabase, userId);
    if (!account) return 'not_saved';
    if (account === 'no_currency') return account;
    const summary = await readPersistedSummary(supabase, userId, account);
    if (!summary) return 'not_saved';
    if ((summary.waiting?.length ?? 0) >= MOST_WAITING) return 'too_many';
    const room = await practiceRoom(summary, fill.symbol);
    if (!room) return 'no_rate';
    if (isOverCash(room, { ...fill, currencyCost: currencyCostOn(fill.notional, fill.symbol, account.currency) })) return 'over_cash';

    const priceDay = input.priceDay ?? exchangeDay(now, exchangeOf(fill.symbol));
    const at = now.toISOString();
    sent = true;
    const { error } = await supabase.from('paper_orders').insert([{
      id, user_id: userId, paper_account_id: account.id, symbol: fill.symbol, side: 'buy', order_type: 'market', quantity: fill.quantity, status: 'open', reason_code: OPEN_TICKET,
      placed: keepPlaced(id, intent, price, priceDay, idea ?? null, reason), created_at: at, updated_at: at,
    }]);
    if (!error) return { id, opens: nextOpen(fill.symbol, at, now) };
    // It is there all the same when only the answer was lost, or when the same buy was sent twice at once.
    const after = await openBuyFor(intent.id);
    return after === 'unread' ? 'unsure' : after ? asPlaced(after, fill.symbol, now) : 'not_saved';
  } catch {
    return sent ? 'unsure' : 'not_saved';
  }
}
