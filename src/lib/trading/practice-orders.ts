/**
 * Orders that wait in the practice account (practice-account-orders-v3.html): limit buys are offered and placed here,
 * sales in practice-sales.ts, and both are filled, looked at and cancelled here. All of it is pretend money, and
 * nothing here can reach a broker or asks a model.
 *
 * An order is one line of paper_orders, `open` while it waits. Nobody watches it: each time the practice account is
 * opened it is worked out from finished days' prices (order-rules.ts), so a fill is the same whenever it is found.
 * What it bought is saved as a normal pretend buy under the order's own id, which the database keeps once. What it sold
 * is closed as a sale by hand is, with the order's id as the reason, so one that stopped halfway is finished next time.
 *
 * `filled_at` is written before either is saved, so an order whose price was reached can no longer be cancelled. On a
 * buy that `ended` it says the price was reached and the practice cash did not cover it.
 *
 * A market buy waits here as well, for the next open (open-buys.ts places it). It is bought at the opening price, as
 * soon as that can be read, and the idea, the reason and Lyra's reading kept with the order are saved with the trade.
 * A limit buy keeps the reader's reason the same way (practice-limit-reason-v3.html).
 *
 * A stop typed when a pretend trade is bought (paper_trade_ideas) is a note and never comes here: only an order sells.
 */
import { amountsIn, commissionFor } from '@/lib/edge/costs';
import { tradingCurrency } from '@/lib/fx';
import { getDashboardData } from '@/lib/data';
import { exchangeOf } from '@/lib/market-calendar';
import { orderPriceFrom, type OrderPriceFrom } from '@/lib/mark-price';
import { readDayBars, type DayBar } from '@/lib/market/day-bars';
import { changesMoney } from '@/lib/symbols';
import { buildPaperOrderIntent } from './order-intent-builder';
import { readLastAccount } from './last-account';
import { openBuysKept } from './open-buys';
import { closingOf, nextOpen, orderDays, workOutOrder, type NextOpen, type OrderAnswer, type OrderFill, type OrderRule } from './order-rules';
import {
  boughtBy, BUY_COLUMNS, getOrCreateAccount, getPaperAccountSummaryAuthAware, inTime, isOrder, ORDER_COLUMNS, orderReason, orderRowOf, readAccount, readPersistedSummary, readWaiting, resolveWriter, saveClose, saveFill,
  type LimitRow, type OpenRow, type OrderRow, type PaperAccount, type PaperWriter, type SaleRow,
} from './paper-account-repo';
import type { PaperAccountSummary } from './paper-account-store';
import { checkPracticeBuy, NO_CURRENCY, NO_RATE, UNREAD, whyNoBuy, type PaperFill } from './paper-fills';
import { costIn, currencyCostOn, paperRates, practiceRoom, type PracticeRoom } from './paper-money';
import type { ReasonGiven } from './paper-reasons';
import { daysToLook, ordersWithNoReason, reasonsKept, saveReason } from './paper-reasons-repo';
import { buildOrder, moveOf, type PaperTryNoOffer, type PaperTryOffer } from './paper-try';
import { keepLimitReason, OPEN_TICKET, readingOf, type PlacedBuy, type ShortBy } from './placed-buy';
import type { ResultDays } from './pretend-trades';
import { closeShort, keepCheckedTo, lossOf, readOpenShorts, workOut as workOutShort, type SavedShort, type WorkedShort } from './short-repo';
import type { ShortClosing } from './short-rules';
import { siteHasAccounts } from './site-accounts';
import { isShort, readTrades } from './trade-sides';
import { buyBecame, countedFrom, exchangeDay, openingOf, plusDays, sharesBecame, type SavedBuy, type SplitsOf } from './trade-splits';
import { readTradeSplits } from './trade-splits-read';
import { aboutAtOpen, freeCash, limitWrong, MOST_WAITING, SELL_KINDS, setAsideFor, usesStop, type FinishedLine, type LimitMoney, type SellKind } from './waiting-orders';

const round2 = (amount: number) => Math.round(amount * 100) / 100;

/** The day the ticket's price was from, kept with the order: a split since that day changes what its price means. */
const TICKET = 'practice_limit:';
export const SALE_TICKET = 'practice_sell:';
const ticketDay = (row: OrderRow) => {
  const said = [TICKET, SALE_TICKET].find((ticket) => row.reason_code?.startsWith(ticket));
  return countedFrom(row.opens ? row.placed?.priceDay : said ? row.reason_code!.slice(said.length) : null, orderDays(row.symbol, row.created_at).placedOn);
};

/** When an order traded, as it is saved: the opening for a buy that waited for it, and otherwise the end of that day. */
const tradedAt = (row: OrderRow, day: string): string => (row.opens ? new Date(openingOf(day, exchangeOf(row.symbol))).toISOString() : closingOf(day, row.symbol));

// ---- Working one out -------------------------------------------------------

interface Worked {
  /** Null: the source did not answer, so nothing is known. */
  answer: OrderAnswer | null;
  /** Finished days only, oldest first, in today's shares. */
  days: DayBar[];
  /** How many shares one share of the ticket is today. Null when the splits could not be read. */
  became: number | null;
  splitsOf: SplitsOf;
}

/** The order as the rules read it. A saved line without the price it needs is refused by them. */
function ruleOf(row: OrderRow): OrderRule {
  if (row.opens) return { type: 'market', side: 'buy' };
  const [stop, limit] = [row.sells ? row.stop_price ?? 0 : 0, row.limit_price ?? 0];
  if (row.sells === 'stop') return { type: 'stop', side: 'sell', stop };
  if (row.sells === 'stop_limit') return { type: 'stop_limit', side: 'sell', stop, limit };
  return { type: 'limit', side: row.sells ? 'sell' : 'buy', limit };
}

/**
 * A limit buy and a stop are always under the price of the day they were typed, and a limit sale is over it. Well past
 * that day's prices on the wrong side, the split record and the prices do not agree: one has a split the other has not.
 * A fill would then be made up, so the splits count as unread.
 */
function agrees(row: OrderRow, became: number, day: DayBar | undefined): boolean {
  if (!day?.range) return true;
  // Its own price was one of that day's, so it is held to both ends.
  if (row.opens) return !row.placed || (row.placed.price / became >= day.range.low * 0.98 && row.placed.price / became <= day.range.high * 1.02);
  const rule = ruleOf(row);
  if (rule.type === 'market') return true;
  if (rule.type === 'limit' && rule.side === 'sell') return rule.limit / became >= day.range.low * 0.98;
  return ('stop' in rule ? rule.stop : rule.limit) / became <= day.range.high * 1.02;
}

/** `asked`: the splits are read again whatever is kept, since what a fill saves is kept for good. */
async function workOut(row: OrderRow, now: Date, asked = false): Promise<Worked> {
  const from = ticketDay(row);
  const today = exchangeDay(now, exchangeOf(row.symbol));
  const [bars, splitsOf] = await Promise.all([
    readDayBars(row.symbol, '1y'),
    readTradeSplits(from < today ? [row.symbol] : [], asked ? row.symbol : undefined),
  ]);
  const read = bars.status === 'read' ? { days: bars.days, lastDayFinished: bars.lastDayFinished } : { days: [], lastDayFinished: true };
  const known = sharesBecame(row.symbol, from, today, splitsOf);
  const became = known !== null && agrees(row, known, read.days.find((day) => day.date === from)) ? known : null;
  return {
    answer: bars.status === 'unread' ? null : workOutOrder({ ...ruleOf(row), symbol: row.symbol, placedAt: row.created_at }, read, became, now),
    days: read.lastDayFinished ? read.days : read.days.slice(0, -1),
    became,
    splitsOf,
  };
}

/** The fill's price in the shares of its own day, which later splits are then counted from. Null when those are not known. */
function pricedThatDay(row: OrderRow, fill: OrderFill, splitsOf: SplitsOf, now: Date): number | null {
  const since = sharesBecame(row.symbol, fill.on, exchangeDay(now, exchangeOf(row.symbol)), splitsOf);
  return since === null ? null : since === 1 ? fill.price : Number((fill.price * since).toFixed(4));
}

/** The buy as it was on its own day: the shares and the price of that day. */
function boughtThatDay(row: LimitRow | OpenRow, fill: OrderFill, splitsOf: SplitsOf, now: Date): { quantity: number; price: number } | null {
  const before = sharesBecame(row.symbol, ticketDay(row), fill.on, splitsOf);
  const price = pricedThatDay(row, fill, splitsOf, now);
  return before === null || price === null ? null : { quantity: row.quantity * before, price };
}

// ---- Settling --------------------------------------------------------------

/** What the practice account may write on a waiting order. `waiting`: only while it still is. False: it was not, or the write was refused. */
async function mark({ supabase, userId }: PaperWriter, id: string, values: { status?: string; filled_at?: string | null; placed?: PlacedBuy }, waiting = false): Promise<boolean> {
  const change = supabase.from('paper_orders').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId).eq('status', 'open');
  const { data, error } = await (waiting ? change.is('filled_at', null) : change).select('id');
  return !error && Boolean(data?.length);
}

interface SavedTrade {
  entry_price: number;
  quantity: number;
  fees: number | null;
}

/** The buy saved for an order. Null: there is none. */
async function tradeOf({ supabase, userId }: PaperWriter, id: string): Promise<SavedTrade | null | 'unread'> {
  const { data, error } = await supabase.from('paper_trades').select('entry_price, quantity, fees').eq('user_id', userId).eq('source_order_id', id).maybeSingle();
  return error ? 'unread' : (data as SavedTrade | null);
}

/** What the reader wrote when they placed it. */
const reasonFor = (row: OrderRow): ReasonGiven | null => (row.sells ? null : row.opens ? row.placed?.reason ?? null : row.reason);

/** What the reader wrote about it, kept with the trade once there is one. The trade stands whether or not it can be, and the words stay with the order. */
async function keepReason({ supabase, userId }: PaperWriter, row: OrderRow): Promise<void> {
  const given = reasonFor(row);
  if (!given) return;
  const kept = await saveReason(supabase, userId, row.id, given).catch(() => ({ saved: false as const, why: 'failed' as const }));
  if (!kept.saved) console.warn(JSON.stringify({ event: 'lyra.paper_open_reason_not_kept', why: kept.why }));
}

/** The same for orders that bought on an earlier visit, which could save the trade and not the words. */
async function keepLateReasons(writer: PaperWriter, orders: OrderRow[]): Promise<void> {
  const said = orders.filter((row) => row.status === 'filled' && reasonFor(row) !== null);
  const without = await ordersWithNoReason(writer.supabase, writer.userId, said.map((row) => row.id));
  for (const row of said) if (without.has(row.id)) await keepReason(writer, row);
}

/** What the shares cost at the open, and the practice cash there was for them. Null when either could not be read. */
async function shortBy({ supabase, userId }: PaperWriter, row: OpenRow, fill: PaperFill): Promise<ShortBy | null> {
  const { data } = await readAccount(supabase, userId);
  const summary = data ? await readPersistedSummary(supabase, userId, data as PaperAccount) : null;
  const room = summary && (await practiceRoom(summary, row.symbol, row.id));
  if (!room) return null;
  const cost = costIn(room, { ...fill, currencyCost: currencyCostOn(fill.notional, row.symbol, room.accountCurrency) });
  return { price: fill.fillPrice, cost: round2(cost), cash: round2(room.cash), currency: room.currency };
}

/** Save what the order bought. True: it is kept, now or from before. False: not yet, and the next visit tries again. Otherwise the practice cash did not cover it. */
async function buy(writer: PaperWriter, row: LimitRow | OpenRow, fill: OrderFill, splitsOf: SplitsOf, now: Date): Promise<boolean | { short: ShortBy | null }> {
  const bought = boughtThatDay(row, fill, splitsOf, now);
  if (!bought) return false;
  const filledAt = tradedAt(row, fill.on);
  const notional = round2(bought.price * bought.quantity);
  const simulated: PaperFill = {
    symbol: row.symbol, side: 'buy', quantity: bought.quantity, fillPrice: bought.price, notional,
    simulatedFee: commissionFor(notional), currencyCost: null, simulatedSlippage: round2(Math.max(0, fill.price - fill.dayPrice) * bought.quantity),
    fillTimestamp: filledAt, sourceOrderIntentId: row.id, currency: tradingCurrency(row.symbol),
  };
  const placed = row.opens ? row.placed : null;
  const reading = placed && readingOf(row.id, placed);
  // The day is the one it was bought on, since a later split and the index fund's price are counted from it.
  // The reason's own row is dated by the database when the trade is saved, which can be months after it was written.
  const wroteOn = reasonFor(row) ? { reasonWrittenOn: orderDays(row.symbol, row.created_at).placedOn } : {};
  const signalSnapshot = { ...reading?.signal, symbol: row.symbol, priceDay: fill.on, ...wroteOn, ...(placed ? { pressed: { price: placed.price, priceDay: placed.priceDay } } : {}) };
  const intent = {
    ...buildPaperOrderIntent({ userId: 'local', symbol: row.symbol, side: 'buy', quantity: bought.quantity, referencePrice: bought.price, signalSnapshot, riskSnapshot: reading?.risk, evidenceRefs: [], aiExplanation: reading?.explanation, now }),
    id: row.id, quantity: bought.quantity, reasonCode: `order:${row.id}`, ...(row.opens ? { orderType: 'market' as const } : { orderType: 'limit' as const, limitPrice: row.limit_price }),
  };
  const outcome = await saveFill(writer, simulated, intent, row.opens ? placed?.idea ?? undefined : { cameFrom: 'own_idea' }, filledAt, fill.at === 'open');
  // A short that lost more than the practice cash stops every buy, and then what was missing is not this buy's own figure.
  if (outcome === 'below_nought') return { short: null };
  if (outcome === 'over_cash') return { short: row.opens ? await shortBy(writer, row, simulated) : null };
  if (typeof outcome !== 'object' && outcome !== 'already_filled') return false;
  await keepReason(writer, row);
  return true;
}

type HeldBuy = SavedBuy & { entry_price: number };

/** Every pretend buy still held, or one share's. Null when they could not be read, which is never "none is". */
async function heldBuys({ supabase }: PaperWriter, accountId: string, symbol?: string): Promise<HeldBuy[] | null> {
  const read = await readTrades<HeldBuy>((columns) => {
    const open = supabase.from('paper_trades').select(columns).eq('paper_account_id', accountId).is('exit_time', null);
    return symbol ? open.eq('symbol', symbol) : open;
  }, `symbol, quantity, ${BUY_COLUMNS}`);
  return read && read.rows.filter((row) => !isShort(row));
}

/** The shares an order was placed on that are still held. */
const underOrder = (row: OrderRow, held: readonly HeldBuy[]) => held.filter((buy) => buy.symbol === row.symbol && boughtBy(buy, row.created_at));

/** What an order sold. Empty: it has sold nothing. */
async function soldBy({ supabase, userId }: PaperWriter, id: string): Promise<Array<HeldBuy & { exit_price: number }> | 'unread'> {
  const { data, error } = await supabase.from('paper_trades').select(`symbol, quantity, exit_price, ${BUY_COLUMNS}`).eq('user_id', userId).eq('exit_reason', orderReason(id));
  return error ? 'unread' : ((data ?? []) as unknown as Array<HeldBuy & { exit_price: number }>);
}

/** Save what the order sold. False: not yet, and the next visit tries again. `gone`: the shares were sold another way. `done`: its own line was completed with it. */
async function sell(writer: PaperWriter, row: SaleRow, fill: OrderFill, splitsOf: SplitsOf, now: Date): Promise<boolean | 'gone' | 'done'> {
  const price = pricedThatDay(row, fill, splitsOf, now);
  if (price === null) return false;
  const kept = await saveClose(writer, { symbol: row.symbol, exitPrice: price, exitFee: null, priceDay: fill.on, order: { id: row.id, placedAt: row.created_at, soldAt: closingOf(fill.on, row.symbol), atOpen: fill.at === 'open' } });
  if (kept !== 'nothing_held') return typeof kept === 'object' && (kept.orderFilled ? 'done' : true);
  // Sold in full on an earlier visit that stopped before the order's own line was written, or sold by hand.
  const sold = await soldBy(writer, row.id);
  return sold === 'unread' ? false : sold.length > 0 || 'gone';
}

/** No day that could fill it has come yet, so there is no price to read. */
const tooSoon = (row: OrderRow, now: Date) => {
  const { firstDay } = orderDays(row.symbol, row.created_at);
  return row.opens ? now.getTime() < openingOf(firstDay, exchangeOf(row.symbol)) : exchangeDay(now, exchangeOf(row.symbol)) < firstDay;
};

/**
 * Bring one waiting order up to date. False: Lyra could not check it, so it waits as it was. `upTo` leaves a buy whose
 * price was reached after that day waiting, for a short that closed itself on it to be saved first.
 */
async function settleOne(writer: PaperWriter, row: OrderRow, now: Date, held: readonly HeldBuy[] | null, upTo?: string): Promise<boolean> {
  if (row.sells && !row.filled_at) {
    if (!held) return false;
    // Its shares were sold by hand, and the order was not cancelled with them.
    if (underOrder(row, held).length === 0) return mark(writer, row.id, { status: 'cancelled' }, true);
  }
  if (!row.sells && row.filled_at) {
    // It was bought before, and an earlier visit stopped with only this line left to write.
    const trade = await tradeOf(writer, row.id);
    if (trade === 'unread') return false;
    if (trade) {
      await keepReason(writer, row);
      return mark(writer, row.id, { status: 'filled' });
    }
  }
  if (!row.filled_at && tooSoon(row, now)) return true;
  // Bought without what was kept for it, the trade would lose the reader's idea in silence. It can still be cancelled.
  if (row.opens && !row.placed) return false;
  let worked = await workOut(row, now);
  if (worked.answer?.state === 'filled') worked = await workOut(row, now, true);
  const { answer, splitsOf } = worked;
  if (!answer || answer.state === 'unread') return false;
  if (answer.state === 'ended') return mark(writer, row.id, { status: 'ended', filled_at: null });
  if (answer.state === 'waiting') return row.filled_at ? mark(writer, row.id, { filled_at: null }) : true;
  if (upTo && !row.sells && answer.fill.on > upTo) return true;
  const reachedAt = tradedAt(row, answer.fill.on);
  // Cancelled a moment ago, or another visit is saving it.
  if (!row.filled_at && !(await mark(writer, row.id, { filled_at: reachedAt }, true))) return true;
  if (row.sells) {
    const sold = await sell(writer, row, answer.fill, splitsOf, now);
    if (sold === 'gone') return mark(writer, row.id, { status: 'cancelled', filled_at: null });
    if (sold === 'done') return true;
    return sold && mark(writer, row.id, { status: 'filled', filled_at: reachedAt });
  }
  const kept = await buy(writer, row, answer.fill, splitsOf, now);
  if (typeof kept === 'object') return mark(writer, row.id, { status: 'ended', filled_at: reachedAt, ...(row.opens && row.placed && kept.short ? { placed: { ...row.placed, short: kept.short } } : {}) });
  return kept && mark(writer, row.id, { status: 'filled', filled_at: reachedAt });
}

/** An order no ticket can place, or a read that broke, is that order's own trouble and stops no other. */
const settle = (writer: PaperWriter, row: OrderRow, now: Date, held: readonly HeldBuy[] | null, upTo?: string) => settleOne(writer, row, now, held, upTo).catch(() => false);

/** Bring every order given up to date, one after another. The ids of those that could not be checked. */
async function settleAll(writer: PaperWriter, accountId: string, rows: readonly OrderRow[], now: Date, upTo?: string): Promise<string[]> {
  const held = rows.some((row) => row.sells) ? await heldBuys(writer, accountId) : [];
  const notChecked: string[] = [];
  for (const row of rows) if (!(await settle(writer, row, now, held, upTo))) notChecked.push(row.id);
  return notChecked;
}

/**
 * Save each short that has closed itself, oldest day first. Its loss comes out of what it set aside, then the free
 * practice cash, then the cash waiting buys keep back, and only then goes below nought: so buys whose price had been
 * reached by that day are made first, and when the free cash does not cover the rest the others are cancelled.
 * The ids of shorts that could not be checked or saved. Null: which are open could not be read.
 */
async function settleShorts(writer: PaperWriter, account: PaperAccount, now: Date): Promise<string[] | null> {
  const open = await readOpenShorts(writer, account.id);
  if (!open) return null;
  const notChecked: string[] = [];
  const closed: Array<{ row: SavedShort; worked: WorkedShort; closing: ShortClosing }> = [];
  for (const row of open) {
    let worked = await workOutShort(row, account, now).catch(() => null);
    if (worked?.answer?.state === 'closed') worked = await workOutShort(row, account, now, true).catch(() => null);
    const answer = worked?.answer;
    if (!worked || !answer || answer.state === 'unread') notChecked.push(row.id);
    else if (answer.state === 'closed') closed.push({ row, worked, closing: answer.closing });
    else await keepCheckedTo(writer, row, answer.checkedTo);
  }
  closed.sort((a, b) => a.closing.on.localeCompare(b.closing.on));
  for (const { row, worked, closing } of closed) {
    const rows = await readWaiting(writer.supabase, account.id);
    if (!rows) return null;
    const ordersNotChecked = await settleAll(writer, account.id, rows, now, closing.on);
    // A stop that could not be checked may have sold before this closed, and its cash would then be missing from the sum.
    const allChecked = notChecked.length === 0 && ordersNotChecked.length === 0;
    if (!(await closeShort(writer, account, row, worked, { closing }, now, allChecked))) {
      notChecked.push(row.id);
      continue;
    }
    if (!lossOf(worked.sale, closing.price).jumped) continue;
    const summary = await readPersistedSummary(writer.supabase, writer.userId, account);
    if (summary && freeCash(summary) <= -0.005) await cancelBuys(writer, account.id);
  }
  return notChecked;
}

/** Cancel every waiting buy whose price has not been reached. */
async function cancelBuys({ supabase }: PaperWriter, accountId: string): Promise<void> {
  await supabase.from('paper_orders').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('paper_account_id', accountId).eq('side', 'buy').eq('status', 'open').is('filled_at', null);
}

interface Settled {
  /** The orders still waiting, and the shorts still open, that Lyra could not check. */
  notChecked: string[];
  /** Null: which orders are over could not be read. */
  finished: FinishedLine[] | null;
}

/** Finished orders are shown for this long, or until they are opened. */
const FINISHED_DAYS = 30;

const endOf = (row: OrderRow): FinishedLine => {
  const reached = row.filled_at ? exchangeDay(new Date(row.filled_at), exchangeOf(row.symbol)) : null;
  return { id: row.id, symbol: row.symbol, end: row.status === 'filled' ? 'filled' : reached ? 'short' : 'ended', on: reached ?? orderDays(row.symbol, row.created_at).endsOn, ...(row.sells ? { sells: row.sells } : {}), ...(row.opens ? { opens: true as const } : {}) };
};

const endedStop = (row: OrderRow) => row.sells !== null && usesStop(row.sells) && row.status === 'ended';

/** The stops that ended on shares still held, with no newer sale set on them: a person may think those shares are covered. */
async function stopsThatEnded(writer: PaperWriter, accountId: string): Promise<FinishedLine[] | null> {
  const { data, error } = await writer.supabase.from('paper_orders').select(ORDER_COLUMNS).eq('paper_account_id', accountId).eq('side', 'sell').in('order_type', SELL_KINDS).order('created_at', { ascending: false }).limit(200);
  if (error) return null;
  const newest = new Map<string, OrderRow>();
  for (const row of (data ?? []).map(orderRowOf)) if (!newest.has(row.symbol)) newest.set(row.symbol, row);
  const ended = [...newest.values()].filter(endedStop);
  const held = ended.length ? await heldBuys(writer, accountId) : [];
  return held && ended.filter((row) => underOrder(row, held).length > 0).map((row) => ({ ...endOf(row), stays: true as const }));
}

/**
 * Work out every open short and waiting order of the signed-in reader and save what became of each. The saves go one
 * after another, so two buys of one share average in turn. Null: which there are could not be read. Never throws.
 */
export async function settlePracticeOrders(now: Date = new Date()): Promise<Settled | null> {
  const none = { notChecked: [], finished: [] };
  try {
    const writer = await resolveWriter();
    if (!writer) return none;
    if (writer === 'not_saved') return null;
    const { data: account, error } = await readAccount(writer.supabase, writer.userId);
    if (error) return null;
    if (!account) return none;
    const shortsNotChecked = await settleShorts(writer, account as PaperAccount, now);
    if (!shortsNotChecked) return null;
    const rows = await readWaiting(writer.supabase, (account as PaperAccount).id);
    if (!rows) return null;
    // Every share's prices are read at once and kept a while, so the turns below do not each wait for their own.
    await Promise.all(rows.filter((row) => !tooSoon(row, now)).map((row) => readDayBars(row.symbol, '1y').catch(() => null)));
    const { id: accountId } = account as PaperAccount;
    const notChecked = [...shortsNotChecked, ...(await settleAll(writer, accountId, rows, now))];
    const since = new Date(now.getTime() - FINISHED_DAYS * 86_400_000).toISOString();
    const [{ data: over, error: overUnread }, { data: opened, error: openedUnread }, stops] = await Promise.all([
      writer.supabase.from('paper_orders').select(ORDER_COLUMNS).eq('paper_account_id', accountId).in('order_type', SELL_KINDS)
        .in('status', ['filled', 'ended']).gte('updated_at', since).order('updated_at', { ascending: false }).limit(MOST_WAITING),
      // Asked for apart: a market line beside every other trade would fill the list above.
      writer.supabase.from('paper_orders').select(ORDER_COLUMNS).eq('paper_account_id', accountId).eq('reason_code', OPEN_TICKET)
        .in('status', ['filled', 'ended']).gte('updated_at', since).order('updated_at', { ascending: false }).limit(MOST_WAITING),
      stopsThatEnded(writer, accountId),
    ]);
    const justNow = new Set(rows.map((row) => row.id));
    await keepLateReasons(writer, [...(opened ?? []), ...(over ?? [])].map(orderRowOf).filter((row) => !justNow.has(row.id)));
    return { notChecked, finished: overUnread || openedUnread || !stops ? null : [...stops, ...(opened ?? []).map(orderRowOf).map(endOf), ...(over ?? []).map(orderRowOf).filter((row) => !endedStop(row)).map(endOf)] };
  } catch {
    return null;
  }
}

/** Settling is given this much of the account's own time. A slower one goes on behind the answer and shows next time. */
export const SETTLE_LIMIT_MS = 4_000;

/**
 * The practice account with its waiting orders brought up to date first, so a fill is in the figures. Null when the
 * account or its orders could not be read. Orders that were too slow to check are shown as not checked.
 */
export function readPracticeAccount(goOn: (work: Promise<unknown>) => void): Promise<PaperAccountSummary | null> {
  const read = async () => {
    const work = settlePracticeOrders();
    const settled = await inTime<Settled | null | 'late'>(work, 'late', SETTLE_LIMIT_MS);
    if (!settled) return null;
    if (settled === 'late') goOn(work);
    const [summary, buysWait] = await Promise.all([getPaperAccountSummaryAuthAware(), openBuysKept()]);
    if (!summary) return null;
    const { notChecked, finished } = settled === 'late' ? { notChecked: null, finished: null } : settled;
    const marked = summary.waiting?.map((order) => (!notChecked || notChecked.includes(order.id) ? { ...order, notChecked: true as const } : order));
    // As drawn (W11): an order nobody is checking comes before those that are.
    const waiting = marked?.sort((a, b) => Number('notChecked' in b) - Number('notChecked' in a));
    const shorts = summary.shorts?.map((short) => (!notChecked || notChecked.includes(short.id) ? { ...short, notChecked: true as const } : short));
    const last = summary.startedAgain ? await readLastAccount() : null;
    return {
      ...summary, ...(buysWait === 'waits' ? { buysWait: true as const } : {}), ...(waiting ? { waiting } : {}), ...(shorts ? { shorts } : {}), ...(last ? { last } : {}),
      ...(finished === null ? { finishedNotRead: true as const } : finished.length ? { finished } : {}),
    };
  };
  return inTime(read(), null);
}

// ---- The ticket ------------------------------------------------------------

/** What the limit ticket needs to work out an order as its price is typed. Money is in the account's currency unless it says otherwise. */
export interface PracticeLimitOffer extends Pick<PaperTryOffer, 'symbol' | 'company' | 'price' | 'currency' | 'move' | 'account' | 'cash' | 'rate' | 'smallest'> {
  ok: true;
  from: OrderPriceFrom;
  money: LimitMoney;
  /** The amounts the practice cash can cover. Empty when it covers none. */
  amounts: number[];
  /** The first and last days an order placed now could buy on. */
  firstDay: string;
  endsOn: string;
  /** The next open, where a market buy waits for it. Left out where one is filled at once. */
  opens?: NextOpen;
  /** Three months of finished daily closes, oldest first, in the share's own currency. Empty when they could not be read. */
  line: Array<{ day: string; close: number }>;
  /** The reader's reason can be kept with the order, and then with its trade. Left out where it cannot, and then none is asked for. */
  asksReason?: true;
}

export const NO_ACCOUNTS = 'A waiting order is kept in an account, and this copy of Lyra has none.';
export const TOO_MANY = `You have ${MOST_WAITING} orders waiting, which is the most there can be.`;

interface Checked {
  offer: PracticeLimitOffer;
  built: Extract<Awaited<ReturnType<typeof buildOrder>>, { intent: unknown }>;
  room: PracticeRoom;
}

/** The offer, with what placing the order checks again. */
async function check(symbol: string, now: Date): Promise<Checked | PaperTryNoOffer> {
  if (!siteHasAccounts()) return { ok: false, reason: NO_ACCOUNTS, wait: true };
  const built = await buildOrder(symbol, 1, now, now);
  if ('reason' in built) return { ok: false, ...built };
  const { intent: { symbol: name }, signal, price, currency, priceDay, prices } = built;
  const summary = await getPaperAccountSummaryAuthAware();
  if (!summary) return { ok: false, reason: UNREAD };
  if (summary.needsCurrency) return { ok: false, reason: NO_CURRENCY, needsCurrency: true };
  const stopped = whyNoBuy(summary, name);
  if (stopped) return { ok: false, ...stopped };
  if ((summary.waiting?.length ?? 0) >= MOST_WAITING) return { ok: false, reason: TOO_MANY };
  const room = await practiceRoom(summary, name);
  if (!room) return { ok: false, reason: NO_RATE };
  const used = (await paperRates([name], room.currency)).used[0];
  const { firstDay, endsOn } = orderDays(name, now.toISOString());
  const kept = await openBuysKept();
  if (kept === 'unread') return { ok: false, reason: UNREAD };
  const opens = kept === 'waits' ? { opens: nextOpen(name, now.toISOString(), now) } : {};
  const line = prices && prices.currency === currency ? prices.points.filter((point) => point.date > plusDays(priceDay, -91)) : [];
  return {
    built, room,
    offer: {
      ok: true, symbol: name, company: signal.companyName, price, currency, move: moveOf(signal, now), from: orderPriceFrom({ signals: [signal] }, name),
      account: room.currency, cash: round2(room.cash), money: { perUnit: room.perUnit, changes: changesMoney(currency, room.accountCurrency) === true },
      rate: used ? { rate: used.rate, day: used.session } : null,
      smallest: amountsIn(room.currency)[0]!, amounts: amountsIn(room.currency).filter((amount) => amount <= room.cash),
      firstDay, endsOn, ...opens, line: line.map(({ date, value }) => ({ day: date, close: value })),
    },
  };
}

export async function offerPracticeLimit(symbol: string, now: Date = new Date()): Promise<PracticeLimitOffer | PaperTryNoOffer> {
  const checked = await check(symbol, now);
  if (!('offer' in checked)) return checked;
  // `opens` is there only where an order has somewhere to keep words (migration 178), and the trade needs its own place for them (172).
  const writer = checked.offer.opens ? await resolveWriter().catch(() => null) : null;
  const asks = writer && writer !== 'not_saved' ? await reasonsKept(writer.supabase) : false;
  return asks ? { ...checked.offer, asksReason: true } : checked.offer;
}

/** `lines`: more of why, a sentence each. `checkAgain`: the price or the cash has moved since the ticket was read. `unsure`: it may have been placed, and the same order sent again finds out. */
export type Placed = { ok: true; id: string } | { ok: false; reason: string; lines?: string[]; checkAgain?: true; unsure?: true };

export const NOT_PLACED = 'No order was placed';

/**
 * Place a limit buy. The browser picks the id, so the same order sent again after a lost answer is found and never
 * placed twice. Everything else is checked again here: the price now, the cash, and that the limit is under the price.
 */
export async function placePracticeLimit(input: { id: string; symbol: string; shares: number; limit: number; reason?: ReasonGiven; now?: Date }): Promise<Placed> {
  const now = input.now ?? new Date();
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return { ok: false, reason: `${NOT_PLACED} because Lyra could not check your sign-in, so try again.` };
  const { supabase, userId } = writer;
  const mine = () => supabase.from('paper_orders').select('id').eq('id', input.id).eq('user_id', userId).maybeSingle();
  const before = await mine();
  if (before.error) return { ok: false, reason: `${NOT_PLACED} because Lyra could not read your practice account, so try again.` };
  if (before.data) return { ok: true, id: input.id };

  const checked = await check(input.symbol, now);
  if (!('offer' in checked)) return { ok: false, reason: checked.reason };
  const { offer: { symbol, money, price }, built, room } = checked;
  const wrong = limitWrong(input.limit, price);
  if (wrong) return { ok: false, reason: input.limit >= price ? `${NOT_PLACED} because the share is now at your price or under it.` : wrong, ...(input.limit >= price ? { checkAgain: true as const } : {}) };
  const notional = round2(input.shares * input.limit);
  const costs = { notional, simulatedFee: commissionFor(notional), currencyCost: currencyCostOn(notional, symbol, room.accountCurrency) };
  const report = checkPracticeBuy({ ...built.intent, quantity: input.shares, notionalValue: notional }, costs, room);
  const stopped = report.blocking[0];
  if (stopped || setAsideFor(input.shares, input.limit, money) - room.cash >= 0.005) {
    return { ok: false, checkAgain: true, reason: `${NOT_PLACED}.`, lines: [`${stopped?.label ?? 'It is more than your practice cash'}.`, ...(stopped?.detail ? [stopped.detail] : [])] };
  }

  const account = await getOrCreateAccount(supabase, userId);
  if (!account || account === 'no_currency') return { ok: false, reason: `${NOT_PLACED} because Lyra could not open your practice account, so try again.` };
  const { error } = await supabase.from('paper_orders').insert([{
    id: input.id, user_id: userId, paper_account_id: account.id, symbol, side: 'buy', order_type: 'limit', quantity: input.shares, limit_price: input.limit,
    status: 'open', reason_code: `${TICKET}${built.priceDay}`, ...(input.reason ? { placed: keepLimitReason(input.reason) } : {}), created_at: now.toISOString(), updated_at: now.toISOString(),
  }]);
  if (!error) return { ok: true, id: input.id };
  // It is there all the same when only the answer was lost, or when the same order was sent twice at once.
  const after = await mine();
  if (after.data) return { ok: true, id: input.id };
  return after.error ? { ok: false, unsure: true, reason: 'Lyra could not tell if it was placed, so press it again: the order is never placed twice.' } : { ok: false, reason: `${NOT_PLACED} because Lyra could not save it, so try again.` };
}

// ---- One order's own view --------------------------------------------------

export interface OrderBar {
  day: string;
  /** Null when the day came without its open, high and low. */
  range: DayBar['range'];
  close: number;
}

/** An order nobody has filled, ended or cancelled, whichever way it trades. */
type NotDone =
  /** Not checked, and why. A day: its prices could not be read, and later days wait for it. */
  | { state: 'not_checked'; what: 'prices' | 'splits' | { day: string } }
  /** Its price was reached and the trade is not saved yet. */
  | { state: 'saving'; on: string };

/** What every order's own screen shows. Shares and prices are in today's shares and the share's own currency unless it says otherwise. */
interface OrderViewBase {
  id: string;
  symbol: string;
  currency: 'USD' | 'AUD' | null;
  quantity: number;
  /** The share has split since the ticket, so its shares and prices are not the figures that were typed. */
  split: boolean;
  placedOn: string;
  firstDay: string;
  endsOn: string;
  today: string;
  /** The last finished days up to five: to now while it waits, to the day it traded once it has. */
  bars: OrderBar[];
}

/** A sale that waits, or did. */
export interface PracticeSaleView extends OrderViewBase {
  opens?: undefined;
  sells: SellKind;
  stop: number | null;
  limit: number | null;
  /** How many of the shares it was placed on are still held. Null when that could not be read. */
  held: number | null;
  /** What one share cost, on average. Null when it is not known. */
  paid: number | null;
  outcome:
    | NotDone
    /** `stopReachedOn`: a stop-limit's stop was reached that day, past its limit too, so it now waits for the limit. */
    | { state: 'waiting'; stopReachedOn: string | null }
    /** `made` is against what was paid, before fees. Null when it is not known, as are the day's own prices. */
    | { state: 'filled'; on: string; price: number; made: number | null; day: DayBar['range'] }
    /** `highs` is a limit sale's: each day's highest price, empty when a day could not be read. */
    | { state: 'ended'; highs: Array<{ day: string; high: number }>; unreadDay: string | null }
    | { state: 'cancelled' };
}

/** What the reader wrote when they placed an order. */
export interface OrderReason {
  given: ReasonGiven;
  /** The day it was bought and the days Lyra checks after it. Null until it buys: nobody knows that day yet. */
  bought: { on: string; days: Array<{ days: ResultDays; on: string }> } | null;
}

/** A limit buy. */
export interface PracticeOrderView extends OrderViewBase {
  opens?: undefined;
  sells?: undefined;
  limit: number;
  /** Left out when they skipped it. */
  reason?: OrderReason;
  /** The practice cash kept back, or that was, in the account's currency. Null when Lyra has no rate for it. */
  setAside: { amount: number; currency: string } | null;
  outcome:
    | NotDone
    | { state: 'waiting' }
    /** `paid` is all it cost, with the fee and any currency cost. `open`: the day opened under the limit. */
    | { state: 'filled'; on: string; price: number; paid: number; open: boolean; low: number | null }
    /** The practice cash did not cover it on the day its price was reached. */
    | { state: 'short'; on: string }
    /** `lows` is each day's lowest price. Empty when a day could not be read: `unreadDay` is then that day, where it is known. */
    | { state: 'ended'; lows: Array<{ day: string; low: number }>; unreadDay: string | null }
    | { state: 'cancelled' };
}

/** A practice buy that waits for the market to open, or did. */
export interface PracticeOpenView extends Omit<OrderViewBase, 'bars'> {
  sells?: undefined;
  opens: NextOpen;
  company: string | null;
  /** The share's price when Buy was pressed. */
  pressed: number | null;
  /** Lyra's score then. Null: it had none, or it is not known. */
  score: number | null;
  /** The reader wrote a reason, which is kept with it. */
  reasonKept?: true;
  /** About what it costs, kept back while it waits. In the account's currency. Null when Lyra has no rate for it. */
  setAside: { amount: number; currency: string } | null;
  outcome:
    | NotDone
    /** `opened`: the market has opened since, and Lyra has no opening price yet. */
    | { state: 'waiting'; opened: boolean }
    /** `paid` is all it cost in the share's own currency, and `costs` the part that is the fee and any currency cost. */
    | { state: 'filled'; at: string; price: number; paid: number; costs: number }
    /** The open cost more than the practice cash. `by` is null when the figures could not be read then. */
    | { state: 'short'; at: string; by: ShortBy | null }
    /** No opening price came for it in all its days. */
    | { state: 'ended' }
    | { state: 'cancelled' };
}

const BARS = 5;

async function readOrder({ supabase, userId }: PaperWriter, id: string): Promise<OrderRow | null | 'unread'> {
  const { data, error } = await supabase.from('paper_orders').select(ORDER_COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle();
  return error ? 'unread' : data && isOrder(data) ? orderRowOf(data) : null;
}

/** What these buys are in the shares of a later day, and all they cost. Null when their splits are not known. */
function countedOn(buys: readonly HeldBuy[], day: string, splitsOf: SplitsOf): { shares: number; cost: number } | null {
  let [shares, cost] = [0, 0];
  for (const one of buys) {
    const became = buyBecame(one, day, splitsOf);
    if (became === null) return null;
    shares += Number(one.quantity) * became;
    cost += Number(one.quantity) * Number(one.entry_price);
  }
  return { shares: Number(shares.toFixed(6)), cost };
}

/** Where an order still open stands when it is not simply waiting, and the last day its picture may show. */
function notDone(answer: OrderAnswer | null, reachedOn: string | null): { outcome: NotDone; upTo?: string } | null {
  if (reachedOn) return { outcome: { state: 'saving', on: reachedOn }, upTo: reachedOn };
  if (!answer) return { outcome: { state: 'not_checked', what: 'prices' } };
  if (answer.state !== 'unread') return null;
  return { outcome: { state: 'not_checked', what: answer.what }, ...(answer.what === 'splits' ? {} : { upTo: plusDays(answer.what.day, -1) }) };
}

async function saleView(writer: PaperWriter, row: SaleRow, now: Date): Promise<PracticeSaleView | 'unread'> {
  const [{ answer, days, became, splitsOf }, { data: account }, sold] = await Promise.all([workOut(row, now), readAccount(writer.supabase, writer.userId), soldBy(writer, row.id)]);
  if (sold === 'unread') return sold;
  const buys = account ? await heldBuys(writer, (account as PaperAccount).id, row.symbol) : null;
  const { placedOn, firstDay, endsOn } = orderDays(row.symbol, row.created_at);
  const exchange = exchangeOf(row.symbol);
  const today = exchangeDay(now, exchange);
  const factor = became ?? 1;
  const reachedOn = row.filled_at ? exchangeDay(new Date(row.filled_at), exchange) : null;
  const held = buys && countedOn(underOrder(row, buys), today, splitsOf);

  let outcome: PracticeSaleView['outcome'];
  let upTo = today;
  let quantity = row.quantity * factor;
  if (row.status === 'filled' && reachedOn) {
    const since = sharesBecame(row.symbol, reachedOn, today, splitsOf) ?? 1;
    const then = countedOn(sold, reachedOn, splitsOf);
    const price = Number(sold[0]?.exit_price ?? 0);
    if (then && then.shares > 0) quantity = then.shares * since;
    outcome = { state: 'filled', on: reachedOn, price: price / since, made: then && then.shares > 0 ? round2(price * then.shares - then.cost) : null, day: days.find((one) => one.date === reachedOn)?.range ?? null };
    upTo = reachedOn;
  } else if (row.status === 'cancelled') outcome = { state: 'cancelled' };
  else if (row.status === 'ended') {
    const whole = row.sells === 'limit' && answer?.state === 'ended' && answer.unreadDay === null;
    outcome = {
      state: 'ended', unreadDay: answer?.state === 'ended' ? answer.unreadDay : null,
      highs: whole ? days.flatMap((day) => (day.range && day.date >= firstDay && day.date <= endsOn ? [{ day: day.date, high: day.range.high }] : [])) : [],
    };
  } else {
    const stands = notDone(answer, reachedOn);
    outcome = stands?.outcome ?? { state: 'waiting', stopReachedOn: answer?.state === 'waiting' ? answer.stopReachedOn : null };
    upTo = stands?.upTo ?? today;
  }

  return {
    id: row.id, symbol: row.symbol, currency: tradingCurrency(row.symbol), quantity, sells: row.sells,
    stop: row.stop_price === null ? null : row.stop_price / factor, limit: row.limit_price === null ? null : row.limit_price / factor,
    split: factor !== 1, placedOn, firstDay, endsOn, today, held: held && held.shares, paid: held && held.shares > 0 ? held.cost / held.shares : null,
    bars: barsTo(days, upTo), outcome,
  };
}

/** The last finished days up to five, ending on `upTo`. */
export const barsTo = (days: readonly DayBar[], upTo: string): OrderBar[] => days.filter((day) => day.date <= upTo).slice(-BARS).map(({ date, range, close }) => ({ day: date, range, close }));

async function viewOf(writer: PaperWriter, row: LimitRow, now: Date): Promise<PracticeOrderView | 'unread'> {
  const [{ answer, days, became, splitsOf }, { data: account }] = await Promise.all([workOut(row, now), readAccount(writer.supabase, writer.userId)]);
  const { placedOn, firstDay, endsOn } = orderDays(row.symbol, row.created_at);
  const exchange = exchangeOf(row.symbol);
  const today = exchangeDay(now, exchange);
  const currency = tradingCurrency(row.symbol);
  const factor = became ?? 1;
  const into = (account as PaperAccount | null)?.currency.toUpperCase();
  const perUnit = into ? (await paperRates([row.symbol], into)).perUnit(row.symbol) : null;
  const reachedOn = row.filled_at ? exchangeDay(new Date(row.filled_at), exchange) : null;

  let outcome: PracticeOrderView['outcome'];
  let upTo = today;
  if (row.status === 'filled' && reachedOn) {
    const trade = await tradeOf(writer, row.id);
    if (trade === 'unread') return trade;
    const since = sharesBecame(row.symbol, reachedOn, today, splitsOf) ?? 1;
    const day = days.find((one) => one.date === reachedOn)?.range ?? null;
    const price = trade ? Number(trade.entry_price) / since : row.limit_price / factor;
    outcome = { state: 'filled', on: reachedOn, price, paid: round2(trade ? Number(trade.entry_price) * Number(trade.quantity) + Number(trade.fees ?? 0) : row.quantity * row.limit_price), open: Boolean(day && day.open <= row.limit_price / factor), low: day?.low ?? null };
    upTo = reachedOn;
  } else if (row.status === 'cancelled') outcome = { state: 'cancelled' };
  else if (row.status === 'ended' && reachedOn) {
    outcome = { state: 'short', on: reachedOn };
    upTo = reachedOn;
  } else if (row.status === 'ended') {
    // What was saved stands. Where the days now read otherwise, one of them could not be read at the time.
    const whole = answer?.state === 'ended' && answer.unreadDay === null;
    outcome = {
      state: 'ended', unreadDay: answer?.state === 'ended' ? answer.unreadDay : null,
      lows: whole ? days.flatMap((day) => (day.range && day.date >= firstDay && day.date <= endsOn ? [{ day: day.date, low: day.range.low }] : [])) : [],
    };
  } else {
    const stands = notDone(answer, reachedOn);
    outcome = stands?.outcome ?? { state: 'waiting' };
    upTo = stands?.upTo ?? today;
  }

  return {
    id: row.id, symbol: row.symbol, currency, quantity: row.quantity * factor, limit: row.limit_price / factor, split: factor !== 1, placedOn, firstDay, endsOn, today,
    setAside: into && perUnit !== null ? { amount: setAsideFor(row.quantity, row.limit_price, { perUnit, changes: changesMoney(currency, into) === true }), currency: into } : null,
    bars: barsTo(days, upTo),
    ...(row.reason ? { reason: { given: row.reason, bought: outcome.state === 'filled' ? { on: outcome.on, days: daysToLook(row.symbol, outcome.on) } : null } } : {}),
    outcome,
  };
}

async function openView(writer: PaperWriter, row: OpenRow, now: Date): Promise<PracticeOpenView | 'unread'> {
  const [{ answer, became, splitsOf }, { data: account }, { signals }] = await Promise.all([workOut(row, now), readAccount(writer.supabase, writer.userId), getDashboardData()]);
  const { placedOn, firstDay, endsOn } = orderDays(row.symbol, row.created_at);
  const exchange = exchangeOf(row.symbol);
  const today = exchangeDay(now, exchange);
  const currency = tradingCurrency(row.symbol);
  const factor = became ?? 1;
  const into = (account as PaperAccount | null)?.currency.toUpperCase();
  const perUnit = into ? (await paperRates([row.symbol], into)).perUnit(row.symbol) : null;
  const { placed } = row;
  const opens = nextOpen(row.symbol, row.created_at, now);
  const score = placed && readingOf(row.id, placed)?.signal.score;

  let outcome: PracticeOpenView['outcome'];
  if (row.status === 'filled' && row.filled_at) {
    const trade = await tradeOf(writer, row.id);
    if (trade === 'unread' || !trade) return 'unread';
    const since = sharesBecame(row.symbol, exchangeDay(new Date(row.filled_at), exchange), today, splitsOf) ?? 1;
    const costs = Number(trade.fees ?? 0);
    outcome = { state: 'filled', at: row.filled_at, price: Number(trade.entry_price) / since, paid: round2(Number(trade.entry_price) * Number(trade.quantity) + costs), costs };
  } else if (row.status === 'cancelled') outcome = { state: 'cancelled' };
  else if (row.status === 'ended') outcome = row.filled_at ? { state: 'short', at: row.filled_at, by: placed?.short ?? null } : { state: 'ended' };
  else {
    // Before the open there is nothing to read, so an unread price is not the reader's to worry about yet.
    const opened = now.getTime() >= Date.parse(opens.at);
    outcome = (opened && notDone(answer, row.filled_at ? exchangeDay(new Date(row.filled_at), exchange) : null)?.outcome) || { state: 'waiting', opened };
  }

  return {
    id: row.id, symbol: row.symbol, company: signals.find((signal) => signal.symbol === row.symbol)?.companyName ?? null, currency, quantity: row.quantity * factor, split: factor !== 1, placedOn, firstDay, endsOn, today, opens,
    pressed: placed && placed.price / factor, score: typeof score === 'number' ? score : null, ...(placed?.reason ? { reasonKept: true as const } : {}),
    setAside: into && perUnit !== null && placed ? { amount: setAsideFor(row.quantity, aboutAtOpen(placed.price), { perUnit, changes: changesMoney(currency, into) === true }), currency: into } : null,
    outcome,
  };
}

export type OrderRead = { ok: true; order: PracticeOrderView | PracticeSaleView | PracticeOpenView } | { ok: false; reason: string; gone?: true };

const ORDER_UNREAD: OrderRead = { ok: false, reason: 'Lyra could not read this order just now, so try again.' };

/** One order, brought up to date first. `cancel` ends it when it is still waiting after that: one already bought stays bought. */
async function openOrder(id: string, cancel: boolean, now: Date): Promise<OrderRead> {
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return ORDER_UNREAD;
  let row = await readOrder(writer, id);
  if (row && row !== 'unread' && row.status === 'open') {
    const { data: account } = await readAccount(writer.supabase, writer.userId);
    // A short that closed itself first can use up the cash a waiting buy keeps back.
    if (account && !row.sells) await settleShorts(writer, account as PaperAccount, now);
    const held = account && row.sells ? await heldBuys(writer, (account as PaperAccount).id, row.symbol) : null;
    const still = row.sells ? row : await readOrder(writer, id);
    if (still && still !== 'unread' && still.status === 'open') await settle(writer, still, now, held);
    // Cancelling needs no price, so an order Lyra cannot check can still be cancelled.
    if (cancel) await mark(writer, id, { status: 'cancelled' }, true);
    row = await readOrder(writer, id);
  }
  if (row === 'unread') return ORDER_UNREAD;
  if (!row) return { ok: false, gone: true, reason: 'There is no such order in your practice account.' };
  if (cancel && row.status === 'open' && !row.filled_at) return { ok: false, reason: 'Lyra could not cancel it just now, so try again.' };
  const order = await (row.sells ? saleView(writer, row, now) : row.opens ? openView(writer, row, now) : viewOf(writer, row, now));
  return order === 'unread' ? ORDER_UNREAD : { ok: true, order };
}

export const viewPracticeOrder = (id: string, now: Date = new Date()): Promise<OrderRead> => openOrder(id, false, now);
export const cancelPracticeOrder = (id: string, now: Date = new Date()): Promise<OrderRead> => openOrder(id, true, now);
