/**
 * Pretend shorts and starting again (practice-account-orders-v3-b.html): what the ticket works from, opening one, its own
 * screen, buying it back, and a new account once a loss has taken the practice cash below nought. The rules are in
 * short-rules.ts and the saving in short-repo.ts. All of it is pretend money: nothing here can reach a broker or asks a model.
 */
import { getDashboardData } from '@/lib/data';
import { amountsIn } from '@/lib/edge/costs';
import { tradingCurrency } from '@/lib/fx';
import { markPrice, oldPriceDay, orderPriceFrom, type OrderPriceFrom } from '@/lib/mark-price';
import { exchangeOf } from '@/lib/market-calendar';
import { priceDayOf } from '@/lib/price-as-of';
import { changesMoney } from '@/lib/symbols';
import { getOrCreateAccount, getPaperAccountSummaryAuthAware, openNextAccount, readAccount, resolveWriter, snapshotEquity, startingMoney, type PaperAccount, type PaperWriter } from './paper-account-repo';
import type { PaperAccountSummary } from './paper-account-store';
import { checkPracticeShort, NO_CURRENCY, NO_RATE, runClose, simulatePaperFill, UNREAD, whyNoBuy } from './paper-fills';
import { currencyCostOn, paperRates, practiceRoom, type PracticeRoom } from './paper-money';
import { buildOrder, moveOf, type PaperTryNoOffer, type PaperTryOffer } from './paper-try';
import { barsTo, NO_ACCOUNTS, NOT_PLACED, settlePracticeOrders, type OrderBar, type Placed } from './practice-orders';
import { CLOSED_ITSELF } from './short-figures';
import { cashOnceClosed, closeShort, lossOf, readShort, workOut, type SavedShort } from './short-repo';
import { broughtIn, buyBackAt, closesAt, LEAST_SHORT_PRICE, lostOnShorts, setAsideForShort, shortAt, type LastAccount } from './short-rules';
import { siteHasAccounts } from './site-accounts';
import { exchangeDay, plusDays, sharesBecame } from './trade-splits';

const round2 = (amount: number) => Math.round(amount * 100) / 100;

// ---- The ticket ------------------------------------------------------------

/** What the ticket works from. Prices are the share's own and `cash` is the account's. */
export interface PracticeShortOffer {
  ok: true;
  symbol: string;
  company: string;
  price: number;
  currency: 'USD' | 'AUD';
  move: PaperTryOffer['move'];
  from: OrderPriceFrom;
  account: string;
  cash: number;
  money: { perUnit: number; changes: boolean };
  /** The rate used, where the share is not in the account's currency. */
  rate: { rate: number; day: string } | null;
  smallest: number;
  /** The amounts whose half the practice cash can cover. Empty when it covers none. */
  amounts: number[];
}

interface Checked {
  offer: PracticeShortOffer;
  built: Extract<Awaited<ReturnType<typeof buildOrder>>, { intent: unknown }>;
  room: PracticeRoom;
}

const NOT_KEPT_YET = "Pretend shorts can't be kept just yet.";

async function check(symbol: string, now: Date): Promise<Checked | PaperTryNoOffer> {
  if (!siteHasAccounts()) return { ok: false, reason: NO_ACCOUNTS, wait: true };
  const built = await buildOrder(symbol, 1, now, now);
  if ('reason' in built) return { ok: false, ...built };
  const { intent: { symbol: name }, signal, price, currency } = built;
  await settlePracticeOrders(now);
  const summary = await getPaperAccountSummaryAuthAware();
  if (!summary) return { ok: false, reason: UNREAD };
  if (summary.needsCurrency) return { ok: false, reason: NO_CURRENCY, needsCurrency: true };
  if (!summary.shortsKept) return { ok: false, reason: NOT_KEPT_YET, wait: true };
  if (summary.belowNought === undefined && summary.shorts?.some((short) => short.symbol === name)) return { ok: false, reason: `You already have a pretend short of ${name}.`, lines: ['Buy it back before you open another.'], wait: true };
  const stopped = whyNoBuy(summary, name);
  if (stopped) return { ok: false, ...stopped };
  // One share is held or shorted, never both: each would hide what the other made.
  if (summary.positions.some((position) => position.symbol === name)) return { ok: false, reason: `Your practice account holds ${name} shares.`, lines: ['Close those before you short it.'], wait: true };
  // A buy that waits would be refused on the day its price came, with its cash still kept back.
  if (summary.waiting?.some((order) => order.symbol === name && !order.sells)) return { ok: false, reason: `You have a pretend order waiting to buy ${name}.`, lines: ['Cancel that order before you short the share.'], wait: true };
  if (price < LEAST_SHORT_PRICE) return { ok: false, reason: `${name} is under ${currency === 'AUD' ? 'A' : 'US'}$${LEAST_SHORT_PRICE} a share.`, lines: ['Lyra has no pretend shorts of a share that low.'], wait: true };
  const room = await practiceRoom(summary, name);
  if (!room) return { ok: false, reason: NO_RATE };
  const used = (await paperRates([name], room.currency)).used[0];
  return {
    built, room,
    offer: {
      ok: true, symbol: name, company: signal.companyName, price, currency, move: moveOf(signal, now), from: orderPriceFrom({ signals: [signal] }, name),
      account: room.currency, cash: round2(room.cash), money: { perUnit: room.perUnit, changes: changesMoney(currency, room.accountCurrency) === true },
      rate: used ? { rate: used.rate, day: used.session } : null, smallest: amountsIn(room.currency)[0]!, amounts: amountsIn(room.currency).filter((amount) => amount / 2 <= room.cash),
    },
  };
}

export async function offerPracticeShort(symbol: string, now: Date = new Date()): Promise<PracticeShortOffer | PaperTryNoOffer> {
  const checked = await check(symbol, now);
  return 'offer' in checked ? checked.offer : checked;
}

/**
 * Open a pretend short at the latest price. The browser picks the id, so the same one sent again after a lost answer is
 * found and never opened twice. `price` is what the ticket showed: any other is looked at again first.
 */
export async function openPracticeShort(input: { id: string; symbol: string; shares: number; price: number; now?: Date }): Promise<Placed> {
  const now = input.now ?? new Date();
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return { ok: false, reason: 'Nothing was shorted because Lyra could not check your sign-in, so try again.' };
  const { supabase, userId } = writer;
  const mine = () => supabase.from('paper_trades').select('id').eq('id', input.id).eq('user_id', userId).maybeSingle();
  const before = await mine();
  if (before.error) return { ok: false, reason: 'Nothing was shorted because Lyra could not read your practice account, so try again.' };
  if (before.data) return { ok: true, id: input.id };

  const checked = await check(input.symbol, now);
  if (!('offer' in checked)) return { ok: false, reason: checked.reason, ...(checked.lines ? { lines: checked.lines } : {}) };
  const { offer: { symbol, price, currency, money }, built, room } = checked;
  if (price !== input.price) return { ok: false, checkAgain: true, reason: 'Nothing was shorted yet.', lines: ['The price has changed since you opened this.', "Today's figures are here now."] };
  const sale = shortAt(input.shares, price, money.changes);
  const notional = round2(sale.quantity * sale.price);
  const stopped = checkPracticeShort({ ...built.intent, side: 'sell', quantity: input.shares, notionalValue: notional }, setAsideForShort(sale), room).blocking[0];
  if (stopped) return { ok: false, checkAgain: true, reason: 'Nothing was shorted.', lines: [`${stopped.label}.`, ...(stopped.detail ? [stopped.detail] : [])] };

  const account = await getOrCreateAccount(supabase, userId);
  if (!account || account === 'no_currency') return { ok: false, reason: 'Nothing was shorted because Lyra could not open your practice account, so try again.' };
  const { error } = await supabase.from('paper_trades').insert([{
    id: input.id, user_id: userId, paper_account_id: account.id, symbol, side: 'short', quantity: input.shares, entry_price: sale.price, entry_time: now.toISOString(), fees: sale.fees,
    slippage: round2((price - sale.price) * input.shares), signal_snapshot: built.intent.signalSnapshot, risk_snapshot: { currency_cost: currencyCostOn(notional, symbol, account.currency), traded_in: currency },
  }]);
  if (!error) {
    await snapshotEquity(supabase, userId, account);
    return { ok: true, id: input.id };
  }
  // It is there all the same when only the answer was lost, or when the same one was sent twice at once.
  const after = await mine();
  if (after.data) return { ok: true, id: input.id };
  return after.error ? { ok: false, unsure: true, reason: 'Lyra could not tell if it was opened, so press it again: the short is never opened twice.' } : { ok: false, reason: `${NOT_PLACED} because Lyra could not save it, so try again.` };
}

// ---- One short's own view --------------------------------------------------

/** Shares and prices are in today's shares and the share's own currency unless it says otherwise. */
export interface PracticeShortView {
  id: string;
  symbol: string;
  currency: 'USD' | 'AUD' | null;
  quantity: number;
  /** What each share went for. */
  soldAt: number;
  /** What the sale brought in, after its fee. */
  broughtIn: number;
  setAside: number;
  closesAt: number;
  /** The share has split since it opened. */
  split: boolean;
  firstDay: string;
  /** The last finished days up to five, ending on the day it closed itself once it has. */
  bars: OrderBar[];
  outcome:
    /** `lost` is at `price`, with the fee to buy it back not in it yet. Under nought is a gain. Both null with no price. `oldDay`: the price's day, when that is more than a session behind. */
    | { state: 'open'; price: number | null; from: OrderPriceFrom | null; oldDay: string | null; lost: number | null;
        /** Lyra could not tell if it has closed, and why. `lastRead` is the last day whose prices it has. */
        unread: { what: 'prices' | 'splits' | { day: string }; lastRead: { day: string; close: number; lost: number } | null } | null }
    /** It closed itself that day and that is not saved yet. */
    | { state: 'saving'; on: string }
    /** `more`: what it lost past what was set aside. `below`: the practice cash this took below nought, in the account's currency. */
    | { state: 'closed'; on: string; price: number; lost: number; day: OrderBar['range']; more: number; below: { had: number; lost: number; now: number; currency: string } | null }
    | { state: 'bought_back'; on: string; price: number; lost: number };
}

export type ShortRead = { ok: true; short: PracticeShortView } | { ok: false; reason: string; lines?: string[]; gone?: true; checkAgain?: true };

const SHORT_UNREAD: ShortRead = { ok: false, reason: 'Lyra could not read this short just now, so try again.' };

/** The practice cash this short took below nought. Null when it did not, or when that is not known. */
async function belowNought(writer: PaperWriter, row: SavedShort, lost: number) {
  const account = await accountOf(writer, row.paper_account_id);
  const now = account && await cashOnceClosed(writer, account, row);
  if (!account || now === null || now >= 0) return null;
  const currency = account.currency.toUpperCase();
  const rate = (await paperRates([row.symbol], currency)).perUnit(row.symbol);
  return rate === null ? null : { had: round2(now + lost * rate), lost: round2(lost * rate), now, currency };
}

async function viewOf(writer: PaperWriter, row: SavedShort, account: Pick<PaperAccount, 'currency'>, now: Date): Promise<PracticeShortView> {
  const { answer, days, became, sale, splitsOf } = await workOut(row, account, now);
  const exchange = exchangeOf(row.symbol);
  const today = exchangeDay(now, exchange);
  const view = {
    id: row.id, symbol: row.symbol, currency: tradingCurrency(row.symbol), quantity: Number(sale.quantity.toFixed(6)), soldAt: sale.price, broughtIn: broughtIn(sale), setAside: setAsideForShort(sale),
    closesAt: closesAt(sale), split: (became ?? 1) !== 1, firstDay: exchangeDay(new Date(row.entry_time ?? now), exchange),
  };
  if (row.exit_time) {
    const on = exchangeDay(new Date(row.exit_time), exchange);
    const price = Number(row.exit_price) / (sharesBecame(row.symbol, on, today, splitsOf) ?? 1);
    const lost = round2(-Number(row.realised_pnl ?? 0));
    if (row.exit_reason !== CLOSED_ITSELF) return { ...view, bars: barsTo(days, on), outcome: { state: 'bought_back', on, price, lost } };
    const more = round2(Math.max(0, lost - view.setAside));
    return { ...view, bars: barsTo(days, on), outcome: { state: 'closed', on, price, lost, day: days.find((day) => day.date === on)?.range ?? null, more, below: more > 0 ? await belowNought(writer, row, lost) : null } };
  }
  if (answer?.state === 'closed') return { ...view, bars: barsTo(days, answer.closing.on), outcome: { state: 'saving', on: answer.closing.on } };
  const { price, from, oldDay } = await priceNow(row.symbol, now);
  const at = (each: number) => round2(each * sale.quantity - view.broughtIn);
  // A price from after a split that could not be read is not set against what was sold before it.
  const known = became === null ? null : price;
  const what = !answer ? 'prices' : answer.state === 'unread' ? answer.what : null;
  const read = barsTo(days, typeof what === 'object' && what ? plusDays(what.day, -1) : today);
  const last = became === null ? undefined : read[read.length - 1];
  return {
    ...view, bars: read,
    outcome: { state: 'open', price: known, from: known === null ? null : from, oldDay, lost: known === null ? null : at(known), unread: what && { what, lastRead: last ? { day: last.day, close: last.close, lost: at(last.close) } : null } },
  };
}

async function priceNow(symbol: string, now: Date): Promise<{ price: number | null; from: OrderPriceFrom | null; oldDay: string | null; priceDay: string | null }> {
  const data = await getDashboardData();
  const signal = data.signals.find((row) => row.symbol === symbol);
  const price = markPrice(signal);
  return signal && price ? { price, from: orderPriceFrom({ signals: [signal] }, symbol), oldDay: oldPriceDay(signal, now), priceDay: priceDayOf(signal) } : { price: null, from: null, oldDay: null, priceDay: null };
}

const accountOf = async ({ supabase, userId }: PaperWriter, id: string) => {
  const { data, error } = await supabase.from('paper_accounts').select('id, starting_cash, currency, name').eq('id', id).eq('user_id', userId).maybeSingle();
  return error || !data ? null : (data as PaperAccount);
};

async function openShort(id: string, now: Date): Promise<{ writer: PaperWriter; row: SavedShort; account: PaperAccount; othersChecked: boolean } | Extract<ShortRead, { ok: false }>> {
  const unread = SHORT_UNREAD as Extract<ShortRead, { ok: false }>;
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return unread;
  const before = await readShort(writer, id);
  // Every short and order in the account is brought up to date, since one that closed first can use the cash another needs.
  const settled = before && before !== 'unread' && !before.exit_time ? await settlePracticeOrders(now) : null;
  const row = before && before !== 'unread' && before.exit_time ? before : await readShort(writer, id);
  if (row === 'unread') return unread;
  if (!row) return { ok: false, gone: true, reason: 'There is no such short in your practice account.' };
  const account = await accountOf(writer, row.paper_account_id);
  return account ? { writer, row, account, othersChecked: settled !== null && settled.notChecked.every((other) => other === id) } : unread;
}

export async function viewPracticeShort(id: string, now: Date = new Date()): Promise<ShortRead> {
  const found = await openShort(id, now);
  return 'ok' in found ? found : { ok: true, short: await viewOf(found.writer, found.row, found.account, now) };
}

const NOT_BOUGHT = 'Nothing was bought back';

/** Buy one back at the latest price. `price` is what the screen showed: any other is looked at again first. One that has closed itself by now is shown as it closed. */
export async function buyBackShort(input: { id: string; price: number; now?: Date }): Promise<ShortRead> {
  const now = input.now ?? new Date();
  const found = await openShort(input.id, now);
  if ('ok' in found) return found;
  const { writer, row, account, othersChecked } = found;
  if (row.exit_time) return { ok: true, short: await viewOf(writer, row, account, now) };
  const worked = await workOut(row, account, now, true);
  if (worked.became === null) return { ok: false, reason: `${NOT_BOUGHT} because Lyra could not read whether this share has split.` };
  if (worked.answer?.state === 'closed') return { ok: false, reason: `${NOT_BOUGHT} because it closed itself on an earlier day.`, checkAgain: true };
  const { price } = await priceNow(row.symbol, now);
  if (price === null) return { ok: false, reason: `${NOT_BOUGHT} because Lyra has no price for this share right now.` };
  if (price !== input.price) return { ok: false, checkAgain: true, reason: `${NOT_BOUGHT} yet.`, lines: ['The price has changed since you opened this.', "Today's figures are here now."] };
  if (!(await closeShort(writer, account, row, worked, { each: buyBackAt(price) }, now, othersChecked))) return { ok: false, reason: `${NOT_BOUGHT} because Lyra could not save it, so try again.` };
  const after = await readShort(writer, input.id);
  return after && after !== 'unread' ? { ok: true, short: await viewOf(writer, after, account, now) } : SHORT_UNREAD;
}

// ---- Starting again --------------------------------------------------------

/** What starting again would do. `open` is what is closed first: "6 NVDA", "10 AMD short", "1 waiting order". */
export interface StartAgainOffer {
  ok: true;
  /** The account being ended, sent back so the same press twice ends one. */
  account: string;
  starts: { cash: number; currency: string };
  open: string[];
  /** How many things are open. */
  count: number;
  /** The account as it will be kept, with all of that already closed. */
  last: Omit<LastAccount, 'endedOn' | 'shortId'>;
}

/** `changed`: something may have been closed before it stopped, so what the page listed as open may not be. */
export type StartedAgain = { ok: true } | { ok: false; reason: string; lines?: string[]; changed?: true };

const NOT_STARTED = 'Lyra could not start again just now.';
const NOTHING_CHANGED = ['Nothing was changed.'];
const count = (many: number, one: string) => `${many.toLocaleString('en-AU')} ${one}${many === 1 ? '' : 's'}`;

interface Ending {
  writer: PaperWriter;
  account: PaperAccount;
  summary: PaperAccountSummary;
  /** What each short still open would make, bought back now, in the account's currency. */
  shorts: Array<{ id: string; symbol: string; made: number }>;
  worth: number;
  /** Every other short and order was looked at, so the cash each of these leaves is known. */
  allChecked: boolean;
}

/** Everything ending the account needs, read before anything is changed. Null: a price, a split or a rate could not be read. 'open': the cash is not below nought. */
async function ending(now: Date): Promise<Ending | null | 'open'> {
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return null;
  const settled = await settlePracticeOrders(now);
  if (!settled) return null;
  const [{ data: account }, summary] = [await readAccount(writer.supabase, writer.userId), await getPaperAccountSummaryAuthAware()];
  if (!account || !summary || summary.standingUnread) return null;
  if (summary.belowNought === undefined) return 'open';
  const { positions, shorts = [], currency = '' } = summary;
  if (summary.notCounted || [...positions, ...shorts].some((one) => one.priceMissing)) return null;
  const { perUnit } = await paperRates([...positions, ...shorts].map((one) => one.symbol), currency);
  let worth = summary.belowNought;
  for (const held of positions) {
    const intent = { side: 'sell', symbol: held.symbol, quantity: held.quantity, id: '' } as Parameters<typeof simulatePaperFill>[0];
    const sold = simulatePaperFill(intent, held.currentPrice, currency);
    const rate = perUnit(held.symbol);
    if (rate === null || !Number.isFinite(rate) || rate <= 0) return null;
    worth += (sold.notional - sold.simulatedFee - (sold.currencyCost ?? 0)) * rate;
  }
  const closing: Ending['shorts'] = [];
  for (const short of shorts) {
    // Buying it back frees what was set aside for it.
    worth += short.setAside;
    const row = await readShort(writer, short.id);
    if (!row || row === 'unread') return null;
    const { sale, became } = await workOut(row, account as PaperAccount, now);
    if (became === null) return null;
    const rate = perUnit(short.symbol);
    if (rate === null || !Number.isFinite(rate) || rate <= 0) return null;
    const made = round2(-lossOf(sale, buyBackAt(short.currentPrice)).lost * rate);
    closing.push({ id: short.id, symbol: short.symbol, made });
    worth += made;
  }
  return { writer, account: account as PaperAccount, summary, shorts: closing, worth: round2(worth), allChecked: settled.notChecked.length === 0 };
}

export async function offerStartAgain(now: Date = new Date()): Promise<StartAgainOffer | { ok: false; reason: string; lines?: string[] }> {
  const end = await ending(now);
  if (end === 'open') return { ok: false, reason: 'Your practice cash is not below nought.', lines: ['You can keep trading in this account.'] };
  const starts = end && await startingMoney(end.writer.supabase, end.writer.userId);
  if (!end || !starts || starts === 'no_currency') return { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };
  const { summary, shorts, account, worth } = end;
  const waiting = summary.waiting?.length ?? 0;
  const open = [
    ...summary.positions.map((held) => `${held.quantity.toLocaleString('en-AU')} ${held.symbol}`), ...(summary.shorts ?? []).map((short) => `${short.quantity.toLocaleString('en-AU')} ${short.symbol} short`),
    ...(waiting ? [count(waiting, 'waiting order')] : []),
  ];
  return { ok: true, account: account.id, starts, open, count: summary.positions.length + shorts.length + waiting, last: { worth, currency: summary.currency ?? account.currency, lost: lostOnShorts([...(summary.closedShorts ?? []), ...shorts]) } };
}

/**
 * End the account and open the next one. Everything is read first, so one price that cannot be read changes nothing. Then
 * waiting orders are cancelled, shares are sold and shorts bought back as ordinary trades, and the new account opens.
 */
export async function startAgain(input: { account: string; owner: string | null; now?: Date }): Promise<StartedAgain> {
  const now = input.now ?? new Date();
  const current = await resolveWriter();
  if (!current || current === 'not_saved') return { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };
  const { data: inUse, error } = await readAccount(current.supabase, current.userId);
  if (error || !inUse) return { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };
  // The same press again after a lost answer: that account is already ended.
  if ((inUse as PaperAccount).id !== input.account) return (await accountOf(current, input.account)) ? { ok: true } : { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };

  const end = await ending(now);
  if (end === 'open') return { ok: false, reason: 'Your practice cash is not below nought.', lines: ['You can keep trading in this account.'] };
  const starts = end && await startingMoney(current.supabase, current.userId);
  if (!end || !starts || starts === 'no_currency') return { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };
  const { writer: { supabase, userId }, account, summary, shorts } = end;
  const stopped = { ok: false as const, changed: true as const, reason: NOT_STARTED, lines: ['Some of what was open may be closed.', 'Your practice account shows what is left.'] };

  if (summary.waiting?.length) {
    const { error: kept } = await supabase.from('paper_orders').update({ status: 'cancelled', updated_at: now.toISOString() }).eq('paper_account_id', account.id).eq('status', 'open').is('filled_at', null);
    if (kept) return { ok: false, reason: NOT_STARTED, lines: NOTHING_CHANGED };
  }
  for (const { id } of shorts) {
    const row = await readShort(end.writer, id);
    if (!row || row === 'unread') return stopped;
    if (row.exit_time) continue;
    const worked = await workOut(row, account, now, true);
    const { price } = await priceNow(row.symbol, now);
    if (worked.became === null || price === null || !(await closeShort(end.writer, account, row, worked, { each: buyBackAt(price) }, now, end.allChecked))) return stopped;
  }
  for (const { symbol } of summary.positions) {
    const { status } = await runClose(symbol, input.owner);
    if (status !== 'closed' && status !== 'no_position') return stopped;
  }
  const after = await getPaperAccountSummaryAuthAware();
  if (!after || after.positions.length || after.shorts?.length || after.standingUnread ||
      after.notCounted?.length || after.splitsUnread?.length || !Number.isFinite(after.equity)) return stopped;
  // What it ended at is kept with it: a later exchange rate would tell it differently.
  const { error: worthNotKept } = await supabase.from('paper_accounts').update({ current_cash: after.equity, updated_at: now.toISOString() }).eq('id', account.id).eq('user_id', userId);
  if (worthNotKept) return stopped;
  return (await openNextAccount(supabase, userId, account, starts)) ? { ok: true } : stopped;
}
