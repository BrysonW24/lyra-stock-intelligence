/**
 * Selling what the practice account holds (practice-account-orders-v3.html, frames 3, 6 and 7): what the ticket works
 * from, a sale at the latest price, and a limit, a stop or a stop-limit that waits. Waiting ones are then filled, shown
 * and cancelled in practice-orders.ts. All of it is pretend money: nothing here can reach a broker or asks a model.
 *
 * A market sale may close part of one position. Waiting sales cover the whole position. A waiting one is on the shares held when
 * it was placed. Any bought later are not in it.
 */
import { getDashboardData } from '@/lib/data';
import { commissionFor } from '@/lib/edge/costs';
import { tradingCurrency } from '@/lib/fx';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { markPrice, oldPriceDay, orderPriceFrom, type OrderPriceFrom } from '@/lib/mark-price';
import { exchangeOf } from '@/lib/market-calendar';
import { readDayBars, type DayBar } from '@/lib/market/day-bars';
import { priceDayOf } from '@/lib/price-as-of';
import { orderDays } from './order-rules';
import { getOrCreateAccount, getPaperAccountSummaryAuthAware, resolveWriter, savedSale } from './paper-account-repo';
import { NO_CURRENCY, runClose, UNREAD } from './paper-fills';
import { paperRates } from './paper-money';
import { NO_ACCOUNTS, NOT_PLACED, SALE_TICKET, settlePracticeOrders, TOO_MANY, type Placed } from './practice-orders';
import type { PaperTryNoOffer } from './paper-try';
import { tradingDayAfter } from './pretend-trades';
import { siteHasAccounts } from './site-accounts';
import { plusDays } from './trade-splits';
import { MOST_WAITING, sellWrong, soldAt, usesLimit, usesStop, type SellKind, type SellPrices } from './waiting-orders';

const round2 = (amount: number) => Math.round(amount * 100) / 100;

/** The biggest fall from one day's close to the next day's open: what a stop cannot stop. */
export interface OvernightFall {
  percent: number;
  from: { day: string; price: number };
  to: { day: string; price: number };
  /** The first day read, when that is much less than a year ago. Null for a whole year. */
  since: string | null;
}

/** The days read cover a year when they start this close to one. */
const LATE_START_DAYS = 14;

/** Null when no day opened under the close before it, or there are too few days to tell. A missing day is not a night. */
export function biggestOvernightFall(days: readonly DayBar[], symbol: string): OvernightFall | null {
  let worst: OvernightFall | null = null;
  const [first, last] = [days[0], days[days.length - 1]];
  if (!first || !last) return null;
  const since = first.date > plusDays(last.date, LATE_START_DAYS - 365) ? first.date : null;
  for (const [place, day] of days.entries()) {
    const before = days[place - 1];
    if (!before || !day.range || tradingDayAfter(before.date, 1, exchangeOf(symbol)) !== day.date) continue;
    const percent = ((before.close - day.range.open) / before.close) * 100;
    if (percent > (worst?.percent ?? 0)) worst = { percent, from: { day: before.date, price: before.close }, to: { day: day.date, price: day.range.open }, since };
  }
  return worst;
}

/** What the ticket needs to work out a sale as its prices are typed. Prices are in the share's own currency. */
export interface PracticeSaleOffer {
  ok: true;
  symbol: string;
  company: string;
  price: number;
  currency: 'USD' | 'AUD';
  from: OrderPriceFrom;
  /** The day the price is from, when that is more than a session behind. Nothing can wait on such a price. */
  oldDay: string | null;
  /** Everything held, in today's shares. */
  shares: number;
  /** What one share cost, on average. */
  paid: number;
  /** A sale at the latest price: what each share goes for, and what all of them bring in less the fee and any currency cost, in the account's currency. */
  now: { price: number; bringsIn: number | null; currencyCost: boolean };
  account: string;
  /** The order already waiting to sell these shares. They cannot be in a second one. */
  waiting: { id: string; sells: SellKind } | null;
  /** The first and last days an order placed now could sell on. */
  firstDay: string;
  endsOn: string;
  /** Three months of finished daily closes, oldest first. Empty when they could not be read. */
  line: Array<{ day: string; close: number }>;
  fall: OvernightFall | null;
}

const NO_PRICE = "Lyra has no price for this share right now, so it can't be sold yet.";
const NO_SPLITS = "Lyra could not read whether this share has split, so it can't be sold yet.";

interface Checked {
  offer: PracticeSaleOffer;
  priceDay: string;
  /** How many orders wait in the account, of every kind. */
  waitingNow: number;
}

/** The offer, with what placing the order needs again. An order already reached is settled first, so shares it sold are not offered. */
async function check(symbol: string, now: Date): Promise<Checked | PaperTryNoOffer> {
  if (!siteHasAccounts()) return { ok: false, reason: NO_ACCOUNTS, wait: true };
  const name = symbol.trim().toUpperCase();
  await settlePracticeOrders(now);
  const summary = await getPaperAccountSummaryAuthAware(name);
  if (!summary) return { ok: false, reason: UNREAD };
  if (summary.needsCurrency) return { ok: false, reason: NO_CURRENCY, needsCurrency: true };
  const held = summary.positions.find((position) => position.symbol === name);
  if (!held || !(held.quantity > 0)) return { ok: false, reason: `Your practice account holds no ${name} shares.`, wait: true };
  if (held.splitsUnread) return { ok: false, reason: NO_SPLITS };

  const history: { prices: DailyPriceSeries | null } = { prices: null };
  const [data, bars] = await Promise.all([
    getDashboardData({ symbol: name, receive: (series) => { history.prices = series; } }),
    readDayBars(name, '1y').catch(() => null),
  ]);
  const signal = data.signals.find((row) => row.symbol === name);
  const [price, currency, priceDay] = [markPrice(signal), tradingCurrency(name), signal ? priceDayOf(signal) : null];
  if (!signal || !price || !currency || !priceDay) return { ok: false, reason: NO_PRICE };

  const account = summary.currency ?? currency;
  const perUnit = (await paperRates([name], account)).perUnit(name);
  const each = soldAt(price);
  const notional = round2(each * held.quantity);
  const { firstDay, endsOn } = orderDays(name, now.toISOString());
  const { prices } = history;
  const waiting = summary.waiting?.find((order) => order.symbol === name && order.sells);
  const days = bars?.status === 'read' ? (bars.lastDayFinished ? bars.days : bars.days.slice(0, -1)) : [];
  return {
    priceDay, waitingNow: summary.waiting?.length ?? 0,
    offer: {
      ok: true, symbol: name, company: signal.companyName, price, currency, from: orderPriceFrom({ signals: [signal] }, name), oldDay: oldPriceDay(signal, now),
      shares: held.quantity, paid: held.avgEntryPrice,
      now: { price: each, bringsIn: perUnit === null ? null : round2((notional - commissionFor(notional) - (held.saleCurrencyCost ?? 0)) * perUnit), currencyCost: Boolean(held.saleCurrencyCost) },
      account, waiting: waiting?.sells ? { id: waiting.id, sells: waiting.sells } : null, firstDay, endsOn,
      line: prices && prices.currency === currency ? prices.points.filter((point) => point.date > plusDays(priceDay, -91)).map(({ date, value }) => ({ day: date, close: value })) : [],
      fall: biggestOvernightFall(days, name),
    },
  };
}

export async function offerPracticeSale(symbol: string, now: Date = new Date()): Promise<PracticeSaleOffer | PaperTryNoOffer> {
  const checked = await check(symbol, now);
  return 'offer' in checked ? checked.offer : checked;
}

/** `made` is what the sale made with every fee and cost in it, in the share's own currency. Null when it is not known. */
export type SoldNow =
  | { ok: true; symbol: string; shares: number; price: number; currency: 'USD' | 'AUD' | null; made: number | null }
  /** `checkAgain`: the price or the shares have changed since the ticket was read. `look`: it may have been sold, so the account says. */
  | { ok: false; reason: string; lines?: string[]; checkAgain?: true; look?: true };

const NOT_SOLD = 'Nothing was sold';

type SaleAsked = { symbol: string; quantity?: number; selectionId?: string };

/**
 * The answer to a part sale that is saved already, or that may be, and null when it is not. The same request sent again gets the sale
 * it made, at the price it was made at. One id with other shares or another name on it is a different request.
 */
async function alreadySold({ symbol, quantity, selectionId }: SaleAsked): Promise<SoldNow | null> {
  const sale = selectionId ? await savedSale(selectionId) : null;
  if (!sale) return null;
  if (sale === 'unread') return { ok: false, look: true, reason: 'Lyra could not check whether this sale is saved, so look at your practice account first.' };
  if (sale.symbol !== symbol.trim().toUpperCase() || sale.quantity !== quantity) {
    return { ok: false, look: true, reason: 'Check your practice account and open a new sale to choose shares again.' };
  }
  return { ok: true, symbol: sale.symbol, shares: sale.quantity, price: sale.price, currency: tradingCurrency(sale.symbol), made: sale.made };
}

/** Sell the selected practice shares at the latest checked price. `seen` is what the ticket showed: anything else is looked at again first. */
export async function sellPracticeNow(input: { symbol: string; shares: number; quantity?: number; selectionId?: string; price: number; owner: string | null; now?: Date }): Promise<SoldNow> {
  // Before the price and the shares are compared: this sale is what changed the shares.
  const before = await alreadySold(input);
  if (before) return before;
  const checked = await check(input.symbol, input.now ?? new Date());
  if (!('offer' in checked)) return { ok: false, reason: checked.reason };
  const { offer } = checked;
  if (offer.price !== input.price || Math.abs(offer.shares - input.shares) > 1e-6) {
    return { ok: false, checkAgain: true, reason: `${NOT_SOLD} yet.`, lines: ['The price or your shares have changed since you opened this.', "Today's figures are here now."] };
  }
  // SellTicket omits both fields for a full close. Never drop a partial sale's request ID.
  if (input.quantity !== undefined || input.selectionId !== undefined) {
    const quantity = input.quantity;
    if (!input.selectionId || quantity === undefined || !Number.isFinite(quantity) ||
        quantity <= 0 || quantity >= input.shares || quantity >= offer.shares) {
      return { ok: false, look: true, reason: 'Check your practice account and open a new sale to choose shares again.' };
    }
  }
  const run = await runClose(offer.symbol, input.owner, undefined, input.quantity === undefined ? undefined : { quantity: input.quantity, expectedShares: input.shares, selectionId: input.selectionId, expectedPrice: input.price });
  if (run.status === 'closed' && run.fill) {
    return { ok: true, symbol: offer.symbol, shares: run.fill.quantity, price: run.fill.fillPrice, currency: run.fill.currency ?? null, made: run.realisedPnl ?? null };
  }
  // It is there all the same when only the answer was lost, or when the same sale was sent twice at once.
  const after = await alreadySold(input);
  if (after) return after;
  if (run.status === 'no_position') return { ok: false, look: true, reason: `Your practice account holds no ${offer.symbol} shares now.` };
  if (run.status === 'blocked_by_risk') return { ok: false, reason: `${NOT_SOLD} because it did not pass the checks.` };
  const [reason = `${NOT_SOLD}.`, ...lines] = (run.error ?? '').split('\n').filter(Boolean);
  return { ok: false, reason, lines, look: true };
}

/**
 * Place a sale that waits. The browser picks the id, so the same order sent again after a lost answer is found and
 * never placed twice. The price now, the shares held and that no other sale waits on them are checked again here.
 */
export async function placePracticeSale(input: { id: string; symbol: string; sells: SellKind; now?: Date } & SellPrices): Promise<Placed> {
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
  const { offer, priceDay, waitingNow } = checked;
  if (waitingNow >= MOST_WAITING) return { ok: false, reason: TOO_MANY };
  if (offer.waiting) return { ok: false, checkAgain: true, reason: `${NOT_PLACED} because one already waits on these shares.` };
  if (offer.oldDay) return { ok: false, checkAgain: true, reason: `${NOT_PLACED} because Lyra has no new price for this share.` };
  const wrong = sellWrong(input.sells, input, offer.price);
  const said = wrong.stop ?? wrong.limit;
  if (said) {
    const moved = input.sells === 'limit' ? (input.limit ?? 0) <= offer.price : (input.stop ?? 0) >= offer.price;
    return { ok: false, reason: moved ? `${NOT_PLACED} because the share is now ${input.sells === 'limit' ? 'at your price or over it' : 'at your stop or under it'}.` : said, ...(moved ? { checkAgain: true as const } : {}) };
  }

  const account = await getOrCreateAccount(supabase, userId);
  if (!account || account === 'no_currency') return { ok: false, reason: `${NOT_PLACED} because Lyra could not open your practice account, so try again.` };
  const { error } = await supabase.from('paper_orders').insert([{
    id: input.id, user_id: userId, paper_account_id: account.id, symbol: offer.symbol, side: 'sell', order_type: input.sells, quantity: offer.shares,
    limit_price: usesLimit(input.sells) ? input.limit : null, stop_price: usesStop(input.sells) ? input.stop : null,
    status: 'open', reason_code: `${SALE_TICKET}${priceDay}`, created_at: now.toISOString(), updated_at: now.toISOString(),
  }]);
  if (!error) return { ok: true, id: input.id };
  // It is there all the same when only the answer was lost, or when the same order was sent twice at once.
  const after = await mine();
  if (after.data) return { ok: true, id: input.id };
  return after.error ? { ok: false, unsure: true, reason: 'Lyra could not tell if it was placed, so press it again: the order is never placed twice.' } : { ok: false, reason: `${NOT_PLACED} because Lyra could not save it, so try again.` };
}
