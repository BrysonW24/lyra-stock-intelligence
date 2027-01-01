/**
 * Supabase persistence for the paper bot - the "survives restarts + has a track record" layer.
 *
 * This binds the paper bot to the migration-020 tables (paper_accounts / paper_orders / paper_trades
 * / paper_positions) + migration-021 paper_equity_snapshots, all owner-scoped by RLS
 * (auth.uid() = user_id). It uses the SAME cookie-aware, RLS-enforced server client the
 * portfolio/watchlist routes use - never the service role - so a user can only ever touch their own
 * rows. When Supabase is not configured, or no user is signed in, callers fall back to the in-memory
 * store (demo mode): nothing here throws into the request path.
 *
 * Verification boundary: the pure mapping (averaging, rollup) is unit-tested; the live round-trip
 * requires a configured Supabase project + an authenticated session (the demo/sim has neither).
 */
import { createHmac } from 'node:crypto';
import { configuredSecret } from './intent-signing';
import { DEMO_OWNER } from './notifications-store';
import { siteHasAccounts } from './site-accounts';
import { markPrice } from '@/lib/mark-price';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getDashboardData } from '@/lib/data';
import { amountsIn, commissionFor, DEFAULT_PAPER_STARTING_CASH } from '@/lib/edge/costs';
import { exchangeOf } from '@/lib/market-calendar';
import { priceDayOf } from '@/lib/price-as-of';
import { tradingCurrency } from '@/lib/fx';
import { changesMoney } from '@/lib/symbols';
import { ideaForSave, noteIndexAtSale, noteLyrasReading, notePartSale, type PaperIdea } from './paper-idea';
import { beforeCurrencyCost, currencyCostOn, isOverCash, paperRates, paysCurrencyCost, practiceRoom, ratesFrom, type BeforeCurrencyCost, type PaperRates } from './paper-money';
import { getPaperAccountSummary as getInMemorySummary, emptyPaperAccountSummary, computeTradeAnalytics, withPriceSessions, type PaperAccountSummary } from './paper-account-store';
import { buyBecame, buyDay, exchangeDay, heldInLaterShares, soldBuyBecame, type SavedBuy, type SplitsOf } from './trade-splits';
import { planPracticeSale, pricePracticeSale } from './practice-fifo';
import { readTradeSplits } from './trade-splits-read';
import { openingAllowed, type OpeningChange } from './opening-amount';
import { nextOpen, orderDays } from './order-rules';
import type { ReasonGiven } from './paper-reasons';
import { limitReasonOf, OPEN_TICKET, placedOf, type PlacedBuy } from './placed-buy';
import { cashAfter, keptCash, shortFigures, type ShortFigures, type ShortRow } from './short-figures';
import { standingOf, type Standing } from './start-again';
import { isShort, readTrades } from './trade-sides';
import { aboutAtOpen, SELL_KINDS, setAsideFor, usesStop, type SellKind, type WaitingLine } from './waiting-orders';
import type { OrderIntent } from './types';
import type { PaperFill } from './paper-bot';

export type ServerClient = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

const round2 = (n: number) => Math.round(n * 100) / 100;
const PAPER_ACCOUNT_NAME = 'Lyra Paper';

// Each approved order is saved once by this server process: a second send, even while the first is still
// being saved, waits for that answer and adds nothing. Keyed by account and order. Not by the intent's
// idempotencyKey, which is the same for every buy of a name on one day: a second buy that day was
// taken for a retry, saved nowhere and still called filled.
const fillSaves = new Map<string, Promise<KeptFill | FillNotKept>>();

/**
 * What became of a write to the signed-in reader's practice account.
 *  - saved: all of it is kept
 *  - not_saved: none of it is kept, so it can be tried again
 *  - unsure: it may be kept in whole or in part, so the reader has to look before trying again
 * `false` where one is returned means there was no account to write to: nobody is signed in, or the
 * site has no accounts.
 */
export type SaveOutcome = 'saved' | 'not_saved' | 'unsure';

/**
 * Why a buy was refused before anything was written:
 *  - no_currency: they have no account yet, and have not said which currency they use
 *  - over_cash: it costs more than the account's cash, fee and currency cost included
 *  - no_rate: Lyra has no rate for the share's currency, so it cannot tell what it costs the account
 *  - below_nought: a short lost more than they had, so nothing new is bought until they start again
 *  - shorted: they have an open short of the same share
 */
export type FillRefused = 'no_currency' | 'over_cash' | 'no_rate' | 'below_nought' | 'shorted';

/** A buy the account kept, with the currency cost it was charged. */
export interface KeptFill {
  fill: PaperFill;
}
export type FillNotKept = Exclude<SaveOutcome, 'saved'> | 'already_filled' | FillRefused;

/** An answer from the database refused the write. With no code, the write may have landed and only the answer was lost. */
const afterError = (error: { code?: string }): Exclude<SaveOutcome, 'saved'> => (error.code ? 'not_saved' : 'unsure');

// ---- Pure mapping (unit-tested, no I/O) -----------------------------------

export interface DbPosition {
  symbol: string;
  quantity: number;
  average_price: number;
}

/** Weighted-average a buy into an existing position (pure). Sells reduce quantity. */
export function averageIn(
  existing: { quantity: number; average_price: number } | null,
  add: { side: string; quantity: number; fillPrice: number },
): { quantity: number; average_price: number } {
  if (add.side !== 'buy') {
    const remaining = (existing?.quantity ?? 0) - add.quantity;
    return { quantity: Math.max(0, remaining), average_price: existing?.average_price ?? add.fillPrice };
  }
  if (!existing || existing.quantity <= 0) return { quantity: add.quantity, average_price: round2(add.fillPrice) };
  const totalQty = existing.quantity + add.quantity;
  const avg = (existing.average_price * existing.quantity + add.fillPrice * add.quantity) / totalQty;
  return { quantity: totalQty, average_price: round2(avg) };
}

/**
 * Realised P/L for each open buy row when a symbol is closed in full: its own price move less its
 * entry fees, less its share of the exit fee (by quantity), less its own currency cost on the way out.
 * The rows sum to the whole round trip.
 */
export function realisedForClose(
  rows: Array<{ entry_price: number; quantity: number; fees: number | null; exitCurrencyCost?: number }>,
  exitPrice: number,
  exitFee: number,
): number[] {
  const totalQty = rows.reduce((sum, r) => sum + Number(r.quantity), 0);
  return rows.map((r) => {
    const qty = Number(r.quantity);
    const share = totalQty > 0 ? (exitFee * qty) / totalQty : 0;
    return round2((exitPrice - Number(r.entry_price)) * qty - Number(r.fees ?? 0) - share - (r.exitCurrencyCost ?? 0));
  });
}

/** The columns of paper_trades that say which day a buy's price is from, and what it was. */
export const BUY_COLUMNS = 'entry_time, entry_price, price_day:signal_snapshot->>priceDay';

/** Buys counted in the shares of a later day: what was paid is the same, for more shares at a lower price. */
const inLaterShares = <Row extends { quantity: number; entry_price?: number | null }>(rows: Row[], factors: number[]) =>
  rows.map((row, i) => ({ ...row, quantity: Number(row.quantity) * factors[i]!, entry_price: Number(row.entry_price) / factors[i]! }));

/** Every factor, or null when one of them is not known. */
const allKnown = (factors: Array<number | null>): number[] | null => (factors.every((factor) => factor !== null) ? (factors as number[]) : null);

interface ClosedRow extends SavedBuy {
  fees: number | null;
  exit_time: string | null;
  exit_price?: number | null;
  realised_pnl: number | null;
  risk_snapshot?: unknown;
  side?: string | null;
}

/**
 * Sales with every row's profit on it. A sale made while the share's splits could not be read was saved with none,
 * and is worked out here now that they can be, the way the sale itself would have been. Nothing is written back.
 * `unknown` holds the shares of those that still cannot be: a missing profit is never counted as nought.
 */
export function withResults<Row extends ClosedRow>(closed: Row[], accountCurrency: string, splitsOf: SplitsOf): { rows: Row[]; unknown: string[] } {
  const sales = new Map<string, Row[]>();
  for (const row of closed) {
    const key = `${row.symbol}|${row.exit_time}`;
    sales.set(key, [...(sales.get(key) ?? []), row]);
  }
  const rows: Row[] = [];
  const unknown = new Set<string>();
  for (const sale of sales.values()) {
    if (sale.every((row) => (row.realised_pnl ?? null) !== null)) {
      rows.push(...sale);
      continue;
    }
    const price = Number(sale[0]!.exit_price ?? 0);
    const factors = allKnown(sale.map((row) => soldBuyBecame(row, row.exit_time!, splitsOf)));
    if (!factors || !(price > 0) || !sale.every((row) => Number(row.entry_price) > 0)) {
      unknown.add(sale[0]!.symbol);
      continue;
    }
    const counted = inLaterShares(sale, factors).map((row) => ({ ...row, exitCurrencyCost: paysCurrencyCost(row) ? currencyCostOn(price, row.symbol, accountCurrency, row.quantity) ?? 0 : 0 }));
    const made = realisedForClose(counted, price, commissionFor(round2(price * counted.reduce((sum, row) => sum + row.quantity, 0))));
    rows.push(...sale.map((row, i) => ({ ...row, realised_pnl: row.realised_pnl ?? made[i]! })));
  }
  return { rows, unknown: [...unknown] };
}

/**
 * One closed trade per full close. Each buy is its own row in paper_trades and a close stamps every
 * open row with the same exit_time, so rows sharing a symbol and exit_time are one round trip.
 */
export function closedRoundTrips(rows: Array<{ symbol: string; exit_time: string | null; realised_pnl: number | null }>): number[] {
  const trips = new Map<string, number>();
  for (const r of rows) {
    if (!r.exit_time) continue;
    const key = `${r.symbol}|${r.exit_time}`;
    trips.set(key, (trips.get(key) ?? 0) + Number(r.realised_pnl ?? 0));
  }
  return [...trips.values()].map(round2);
}

/**
 * Roll persisted rows up into the shared PaperAccountSummary shape (pure). Prices stay in each share's
 * own currency; values and profits are in the account's currency at the rates given. A share with no rate is listed and
 * kept out of every total.
 */
export function rollupPersisted(input: {
  positions: DbPosition[];
  feesBySymbol: Record<string, number>;
  priceOf: (symbol: string) => number;
  startingCash: number;
  equityCurve: number[];
  /** When the last point of it was saved. */
  equityTo?: string;
  fillCount: number;
  /** The account's currency, for the rates given. */
  currency: string;
  /** One figure per closed trade, already in the account's currency. */
  closedRealisedPnls?: number[];
  rates?: PaperRates;
  /** For each share held, the buys still open, with the note each was kept with. */
  openRows?: Array<{ symbol: string; quantity: number; risk_snapshot?: unknown }>;
  /** Closed trades in the total with shares bought before practice trades paid the currency cost. A trade left out for want of a rate is not one. */
  closedBeforeCurrencyCost?: number;
  /** Shares already sold that no rate could be found for. */
  closedNotCounted?: string[];
  /** Shares held that have a price and whose splits since the buy could not be read. `priceOf` gives none for them. */
  heldSplitsUnread?: ReadonlySet<string>;
  /** Shares sold whose result is not known, as their splits could not be read. */
  closedSplitsUnread?: string[];
  /** Its pretend shorts. What the ones that are over made is in `closedRealisedPnls`. */
  shorts?: ShortFigures;
  /** Whether one of them took the practice cash below nought. */
  standing?: Standing;
}): PaperAccountSummary {
  const rates = input.rates ?? ratesFrom([], input.currency);
  const { shorts } = input;
  const notCounted = new Set([...(input.closedNotCounted ?? []), ...(input.closedSplitsUnread ?? []), ...(shorts?.notCounted ?? [])]);
  let totalInvested = 0;
  let marketValue = 0;
  let totalPnl = 0;
  const positions = input.positions
    .filter((p) => p.quantity > 0)
    .map((p) => {
      const currentPrice = input.priceOf(p.symbol) || p.average_price;
      const rate = rates.perUnit(p.symbol);
      const cost = p.average_price * p.quantity * (rate ?? 1);
      const mv = currentPrice * p.quantity * (rate ?? 1);
      const fees = input.feesBySymbol[p.symbol] ?? 0;
      const unrealisedPnl = round2(mv - cost - fees * (rate ?? 1));
      const buys = (input.openRows ?? []).filter((row) => row.symbol === p.symbol);
      const before = beforeCurrencyCost(p.symbol, buys, input.currency);
      const paying = buys.filter(paysCurrencyCost).reduce((sum, row) => sum + Number(row.quantity), 0);
      const saleCurrencyCost = currencyCostOn(currentPrice * paying, p.symbol, input.currency);
      if (rate === null) notCounted.add(p.symbol);
      else {
        totalInvested += cost;
        marketValue += mv;
        totalPnl += unrealisedPnl;
      }
      return {
        symbol: p.symbol,
        quantity: p.quantity,
        avgEntryPrice: round2(p.average_price),
        totalFees: round2(fees),
        openedAt: '',
        currentPrice: round2(currentPrice),
        marketValue: round2(mv),
        unrealisedPnl,
        unrealisedPnlPct: cost > 0 ? round2((unrealisedPnl / cost) * 100) : 0,
        // No scan price: the mark is the entry price, so the P/L is fees only and not a measurement.
        ...(input.priceOf(p.symbol) ? {} : { priceMissing: true }),
        ...(input.heldSplitsUnread?.has(p.symbol) ? { splitsUnread: true } : {}),
        currency: tradingCurrency(p.symbol),
        ...(rate === null ? { notCounted: true } : {}),
        ...(before ? { beforeCurrencyCost: before } : {}),
        ...(saleCurrencyCost ? { saleCurrencyCost } : {}),
      };
    });
  const unrealisedPnl = round2(totalPnl + (shorts?.made ?? 0));
  const analytics = computeTradeAnalytics(input.closedRealisedPnls ?? []);
  const equity = round2(input.startingCash + analytics.realisedPnl + unrealisedPnl);
  const staked = totalInvested + (shorts?.sold ?? 0);
  return {
    positions: positions.sort((a, b) => b.marketValue - a.marketValue),
    totalInvested: round2(totalInvested),
    marketValue: round2(marketValue),
    unrealisedPnl,
    unrealisedPnlPct: staked > 0 ? round2((unrealisedPnl / staked) * 100) : 0,
    openPositions: positions.length + (shorts?.lines.length ?? 0),
    fillCount: input.fillCount,
    startingEquity: input.startingCash,
    equity,
    equityCurve: input.equityCurve.length >= 1 ? input.equityCurve : [input.startingCash, equity],
    ...(input.equityTo ? { equityTo: input.equityTo } : {}),
    realisedPnl: analytics.realisedPnl,
    closedTrades: analytics.closedTrades,
    wins: analytics.wins,
    losses: analytics.losses,
    winRate: analytics.winRate,
    avgWin: analytics.avgWin,
    avgLoss: analytics.avgLoss,
    expectancy: analytics.expectancy,
    dataSource: 'persisted',
    currency: input.currency,
    ...(rates.used.length ? { rates: rates.used } : {}),
    ...(input.closedBeforeCurrencyCost ? { closedBeforeCurrencyCost: input.closedBeforeCurrencyCost } : {}),
    ...(notCounted.size ? { notCounted: [...notCounted].sort() } : {}),
    ...(input.closedSplitsUnread?.length ? { splitsUnread: [...input.closedSplitsUnread].sort() } : {}),
    ...(shorts?.lines.length ? { shorts: shorts.lines, behindShorts: shorts.behind } : {}),
    ...(shorts?.ends.length ? { closedShorts: shorts.ends } : {}),
    ...(input.standing?.state === 'below' ? { belowNought: round2(equity - marketValue - (shorts?.made ?? 0) - (shorts?.setAside ?? 0)) } : {}),
    ...(input.standing?.state === 'unread' ? { standingUnread: true as const } : {}),
  };
}

// ---- Auth resolution ------------------------------------------------------

/**
 * Only a clear answer means nobody is signed in: no error, no session, or the sign-in service refusing the
 * session. Too many requests, a lost connection or a reply that is not the service's own is no answer.
 */
export function nobodySignedIn(error: { name?: string; status?: number } | null): boolean {
  if (!error || error.name === 'AuthSessionMissingError') return true;
  const status = error.status ?? 0;
  return error.name === 'AuthApiError' && status >= 400 && status < 500 && status !== 429;
}

export interface PaperWriter {
  supabase: ServerClient;
  userId: string;
}

/** The signed-in reader, or why there is none. A sign-in that could not be checked is not "nobody is signed in". */
export async function resolveWriter(): Promise<PaperWriter | false | 'not_saved'> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return { supabase, userId: data.user.id };
  return nobodySignedIn(error) ? false : 'not_saved';
}

/** A read that takes longer than this is answered as one that could not be made. */
export const READ_LIMIT_MS = 8_000;

/** The answer, or `late` once the limit has passed. For reads only: a write that is late may still land. */
export async function inTime<T>(read: Promise<T>, late: T, limitMs = READ_LIMIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>((done) => {
    timer = setTimeout(() => done(late), limitMs);
  });
  try {
    return await Promise.race([read, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whose alerts a request reads and writes: the reader's own when signed in, none for a visitor, and the
 * reader's own browser's on a site with no accounts. `unread` when the sign-in could not be checked: do nothing then.
 */
export async function alertOwner(caller: { authenticated: boolean; identity: string }): Promise<{ owner: string | null } | 'unread'> {
  if (caller.authenticated) return { owner: caller.identity };
  if (!siteHasAccounts()) return { owner: DEMO_OWNER };
  const reader = await inTime(resolveWriter().catch(() => 'not_saved' as const), 'not_saved');
  return reader ? 'unread' : { owner: null };
}

export const SIGN_IN_UNREAD = 'Nothing was done because Lyra could not check your sign-in, so try again.';

/**
 * The one id a person's first account can have, so two requests at once cannot each open one. Signed with
 * the server's secret, so nobody else can work it out. An account already open is found by its owner, never
 * by this id, so a changed secret loses nothing. Null with no secret set, as on a copy someone hosts
 * themselves: the database then picks a random id, and there two first requests at once could each open one.
 */
const firstAccountId = (userId: string) => signedId(`lyra-paper-account:${userId}`);
/** The same for the account after one, so pressing "Start again" twice opens one. */
const nextAccountId = (userId: string, after: string) => signedId(`lyra-paper-account:${userId}:after:${after}`);

function signedId(of: string): string | null {
  const secret = configuredSecret();
  if (!secret) return null;
  const hex = createHmac('sha256', secret).update(of).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The name of a person's second account and each one after it, opened when they start again. The number has four places so the newest sorts last by name. */
const nextName = (name: string | undefined) => `${PAPER_ACCOUNT_NAME} ${String(Number(/ (\d{4})$/.exec(name ?? '')?.[1] ?? 1) + 1).padStart(4, '0')}`;

/** The account in use: the one they last started again with, and otherwise their first. */
export async function readAccount(supabase: ServerClient, userId: string) {
  return supabase
    .from('paper_accounts')
    .select('id, starting_cash, currency, name')
    .eq('user_id', userId)
    .order('name', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
}

export interface PaperAccount {
  id: string;
  starting_cash: number;
  /** The currency its cash, totals and line are in. Set when it is opened and never changed after. */
  currency: string;
  name?: string;
}

/** What an account opened now would start with. `no_currency`: they saved cash without saying which currency it is in. */
export async function startingMoney(supabase: ServerClient, userId: string): Promise<{ cash: number; currency: string } | 'no_currency' | null> {
  // Start a NEW account from the user's real available cash, not a $100k fantasy - a beginner
  // should build a track record at the size they can actually deploy. With no cash on file it is a
  // small amount of US dollars, whatever currency they use: the same number in yen would buy nothing.
  const [{ data: profile, error: cashErr }, { data: money, error: currencyErr }] = await Promise.all([
    supabase.from('operator_profiles').select('cash_available').eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('base_currency').eq('id', userId).maybeSingle(),
  ]);
  // Unread cash is not "no cash on file": an account opened now would keep the wrong size for good.
  if (cashErr || currencyErr) return null;
  const realCash = Number(profile?.cash_available);
  const hasCash = Number.isFinite(realCash) && realCash > 0;
  // Saved cash is in their own currency. With none saved Lyra asks, and never takes it for US dollars.
  const cashCurrency = hasCash ? String(money?.base_currency ?? '').trim().toUpperCase() : 'USD';
  if (!/^[A-Z]{3}$/.test(cashCurrency)) return 'no_currency';
  // An account keeps the size it opens with. One smaller than the smallest pretend trade could never buy anything, so
  // that one opens as an account with no cash on file does.
  const usesOwn = hasCash && Math.round(realCash) >= amountsIn(cashCurrency)[0];
  return { cash: usesOwn ? Math.round(realCash) : DEFAULT_PAPER_STARTING_CASH, currency: usesOwn ? cashCurrency : 'USD' };
}

/** The reader's account, opened on first use. `no_currency`: they have none, and saved cash without saying which currency it is in. */
export async function getOrCreateAccount(supabase: ServerClient, userId: string): Promise<PaperAccount | 'no_currency' | null> {
  const { data: existing, error: readErr } = await readAccount(supabase, userId);
  // An unread account is not a missing one. Making another would put the next trade where nobody looks.
  if (readErr) return null;
  if (existing) return existing as PaperAccount;
  const firstId = firstAccountId(userId);
  if (!firstId) console.warn(JSON.stringify({ event: 'lyra.paper_account_no_server_secret' }));
  const starts = await startingMoney(supabase, userId);
  if (!starts || starts === 'no_currency') return starts;
  const account = { user_id: userId, name: PAPER_ACCOUNT_NAME, starting_cash: starts.cash, current_cash: starts.cash, currency: starts.currency };
  const open = (row: Record<string, unknown>) => supabase.from('paper_accounts').insert([row]).select('id, starting_cash, currency').single();
  let { data: created, error } = await open(firstId ? { id: firstId, ...account } : account);
  if (error?.code === '23505') {
    // Another request opened it between the read and the write, so use that one.
    ({ data: created, error } = await readAccount(supabase, userId));
    // The id is taken and not by this person: the database picks another.
    if (!error && !created) ({ data: created, error } = await open(account));
  }
  if (error || !created) return null;
  return created as PaperAccount;
}

/** Open the account that comes after this one, with nothing in it. False: it was not opened, and this one is still in use. */
export async function openNextAccount(supabase: ServerClient, userId: string, after: PaperAccount, starts: { cash: number; currency: string }): Promise<boolean> {
  const id = nextAccountId(userId, after.id);
  const row = { ...(id ? { id } : {}), user_id: userId, name: nextName(after.name), starting_cash: starts.cash, current_cash: starts.cash, currency: starts.currency };
  const { error } = await supabase.from('paper_accounts').insert([row]).select('id').single();
  if (!error) return true;
  // The answer may be all that was lost, or another press opened it.
  const { data } = await readAccount(supabase, userId);
  return Boolean(data) && (data as PaperAccount).id !== after.id;
}

// ---- Public API (auth-aware; safe to call from any request) ----------------

/**
 * Change what the reader's practice account starts with, while nothing was ever bought or ordered in it: an order that
 * ended with nothing bought counts too (ruled 27 Dec 2026). It looks and then saves, so a buy saved from another tab
 * between the two is not seen. No step in the database holds both.
 */
export async function changeOpeningAmount(amount: number): Promise<OpeningChange> {
  const writer = await resolveWriter();
  if (!writer || writer === 'not_saved') return 'unread';
  const { supabase, userId } = writer;
  const account = await getOrCreateAccount(supabase, userId);
  if (!account) return 'unread';
  if (account === 'no_currency') return account;
  if (!openingAllowed(amount, account.currency)) return 'not_allowed';
  const [trades, holdings, ordered] = await Promise.all([
    supabase.from('paper_trades').select('id').eq('paper_account_id', account.id).limit(1),
    supabase.from('paper_positions').select('quantity').eq('paper_account_id', account.id),
    everOrdered(supabase, account.id),
  ]);
  if (trades.error || holdings.error || ordered === null) return 'unread';
  const holds = ((holdings.data ?? []) as Array<{ quantity: number }>).some((row) => Number(row.quantity) > 0);
  if (trades.data?.length || holds || ordered) return 'started';
  const { data, error } = await supabase
    .from('paper_accounts')
    .update({ starting_cash: amount, current_cash: amount, updated_at: new Date().toISOString() })
    .eq('id', account.id)
    .eq('user_id', userId)
    .select('id');
  if (error) return afterError(error);
  return data?.length ? 'changed' : 'not_saved';
}

/** Add a point to the equity curve. The curve is a drawing of the account, so a missed point does not undo a trade. */
export async function snapshotEquity(supabase: ServerClient, userId: string, account: PaperAccount): Promise<void> {
  try {
    const summary = await readPersistedSummary(supabase, userId, account);
    // A total with a share left out of it is not a point on the account's line, nor is one with a share whose splits were not read.
    if (!summary || summary.notCounted || [...summary.positions, ...(summary.shorts ?? [])].some((position) => position.splitsUnread)) return;
    await supabase.from('paper_equity_snapshots').insert([
      { user_id: userId, paper_account_id: account.id, equity: summary.equity, unrealised_pnl: summary.unrealisedPnl },
    ]);
  } catch {
    // The trade is already kept.
  }
}

/**
 * Save a simulated fill for a signed-in reader, once for each order. Answers false when there is no
 * account to save to, and `already_filled` for an order that was saved before. A kept fill comes back with
 * its currency cost, worked out here because only the account knows its own currency. Never throws.
 */
export async function persistFillIfAuthed(fill: PaperFill, intent: OrderIntent, idea?: PaperIdea): Promise<false | KeptFill | FillNotKept> {
  const writer = await resolveWriter().catch(() => 'not_saved' as const);
  if (!writer || writer === 'not_saved') return writer;
  const key = `${writer.userId}:${intent.id}`;
  const first = fillSaves.get(key);
  if (first) {
    const outcome = await first;
    return typeof outcome === 'object' ? 'already_filled' : outcome;
  }
  const save = saveFill(writer, fill, intent, idea);
  fillSaves.set(key, save);
  const outcome = await save;
  // Nothing was kept, so the same order can be tried again. An unsure one is not: it could buy twice.
  if (typeof outcome === 'string' && outcome !== 'unsure') fillSaves.delete(key);
  return outcome;
}

/** Whether the signed-in reader's order was saved. A save of it still being made here is waited for. Never throws. */
export async function orderSaved(orderId: string): Promise<boolean | 'unread'> {
  try {
    const writer = await resolveWriter();
    // With no account to look in, a pretend trade is in the reader's own browser, so "not bought" is not known here.
    if (!writer || writer === 'not_saved') return 'unread';
    await fillSaves.get(`${writer.userId}:${orderId}`);
    const { data, error } = await writer.supabase.from('paper_trades').select('id').eq('user_id', writer.userId).eq('source_order_id', orderId).limit(1);
    return error || !data ? 'unread' : data.length > 0;
  } catch {
    return 'unread';
  }
}

/**
 * A buy must fit the cash the account has now, not when it was proposed. Null: it does. An order that was
 * saved before is let through, because its own cost is what used the cash, and the save adds nothing for it.
 */
async function refusedForCash(supabase: ServerClient, userId: string, account: PaperAccount, fill: PaperFill, orderId: string): Promise<'not_saved' | FillRefused | null> {
  const summary = await readPersistedSummary(supabase, userId, account);
  if (!summary) return 'not_saved';
  const room = await practiceRoom(summary, fill.symbol, orderId);
  if (!room) return 'no_rate';
  const why = summary.belowNought !== undefined ? 'below_nought' : summary.standingUnread ? 'not_saved' : summary.shorts?.some((short) => short.symbol === fill.symbol) ? 'shorted' : isOverCash(room, fill) ? 'over_cash' : null;
  if (!why) return null;
  // Until migration 134 there is no order id to look for: that read fails, and the buy is refused.
  const { data: before } = await supabase.from('paper_trades').select('id').eq('user_id', userId).eq('source_order_id', orderId).limit(1);
  return before?.length ? null : why;
}

/**
 * A waiting order is found to have been bought on an earlier day than it is saved, so its trade is given that day. Its
 * own line in paper_orders says what it was, so the market line the save adds beside it is taken away. The trade is
 * already kept: neither is worth undoing it for.
 */
async function datedFill({ supabase, userId }: PaperWriter, tradeId: string, reasonCode: string, filledAt: string): Promise<void> {
  const answers = await Promise.all([
    supabase.from('paper_trades').update({ entry_time: filledAt }).eq('id', tradeId).eq('user_id', userId),
    supabase.from('paper_orders').delete().eq('user_id', userId).eq('order_type', 'market').eq('reason_code', reasonCode),
  ]);
  for (const { error } of answers) if (error) console.warn(JSON.stringify({ event: 'lyra.paper_waiting_fill_not_dated', code: error.code ?? 'unknown' }));
}

/**
 * The trade, then the averaged position, then the order line and a point on the equity curve. `filledAt` is for a
 * waiting order, whose reason code is its own and no other order's.
 */
export async function saveFill({ supabase, userId }: PaperWriter, simulated: PaperFill, intent: OrderIntent, idea?: PaperIdea, filledAt?: string, atOpen?: boolean): Promise<KeptFill | FillNotKept> {
  let started = false;
  try {
    const account = await getOrCreateAccount(supabase, userId);
    if (!account) return 'not_saved';
    if (account === 'no_currency') return account;
    const fill: PaperFill = { ...simulated, currencyCost: currencyCostOn(simulated.notional, simulated.symbol, account.currency) };
    // One column holds every cost of the buy. The currency part is also noted beside it, which is how a trade
    // that pays it is told from one made before practice trades did.
    const fees = round2(fill.simulatedFee + (fill.currencyCost ?? 0));
    let exchange: { rate: number; from: string; to: string; day: string } | undefined;
    if (fill.side === 'buy') {
      const refused = await refusedForCash(supabase, userId, account, fill, intent.id);
      if (refused) return refused;
      // The rate this buy was worked out at, kept with the trade from 26 Dec 2026 so a later gain can be split into
      // share price and currency. Only where money was changed. A trade from before has none, and nothing is back-filled.
      const rate = account.currency ? (await paperRates([fill.symbol], account.currency)).used[0] : undefined;
      if (rate) exchange = { rate: rate.rate, from: rate.from, to: rate.to, day: rate.session };
    }
    const risk = { ...intent.riskSnapshot, currency_cost: fill.currencyCost, ...(exchange ? { exchange_rate: exchange } : {}) };

    // A buy is saved in one step: all of it or none, and the same order never twice (migration 134).
    if (fill.side === 'buy') {
      started = true;
      const { data, error } = await supabase.rpc('save_paper_fill', {
        p_account_id: account.id,
        p_order_id: intent.id,
        p_symbol: fill.symbol,
        p_quantity: fill.quantity,
        p_fill_price: fill.fillPrice,
        p_fee: fees,
        p_slippage: fill.simulatedSlippage,
        p_reason_code: intent.reasonCode,
        p_signal: intent.signalSnapshot ?? null,
        p_risk: risk,
        p_thesis: intent.aiExplanation ? { ai_explanation: intent.aiExplanation } : null,
        ...(idea ? { p_idea: ideaForSave(idea) } : {}),
      });
      if (!error) {
        const kept = (data as Array<{ saved_trade_id: string; already_saved: boolean }> | null)?.[0];
        if (!kept) return 'unsure';
        if (filledAt) await datedFill({ supabase, userId }, kept.saved_trade_id, intent.reasonCode, filledAt);
        // Another server, or this one before a restart, saved it. Telling it as a new fill would name a new price.
        if (kept.already_saved) return 'already_filled';
        await snapshotEquity(supabase, userId, account);
        if (idea) await noteLyrasReading({ tradeId: kept.saved_trade_id, userId, fill, signal: intent.signalSnapshot, boughtAt: filledAt, atOpen });
        return { fill };
      }
      // Until 134 is applied the function is not there, nothing was written, and the steps below save it.
      if (error.code !== 'PGRST202' && error.code !== '42883') return afterError(error);
      // The older steps have nowhere to keep an idea. Saving the trade without it would lose the reader's reason in silence.
      if (idea) return 'not_saved';
      started = false;
    }

    // Read before anything is written. An unread position is not an empty one: averaging a buy into
    // nothing would replace the shares already held.
    const { data: existing, error: readErr } = await supabase
      .from('paper_positions')
      .select('quantity, average_price')
      .eq('paper_account_id', account.id)
      .eq('symbol', fill.symbol)
      .maybeSingle();
    if (readErr) return 'not_saved';
    const existingPos = existing as { quantity: number; average_price: number } | null;
    const next = averageIn(existingPos, fill);
    // Only preserve opened_at when updating a still-OPEN position; reset it on re-entry after a close-out.
    const isReentry = !existingPos || Number(existingPos.quantity) <= 0;
    const now = new Date().toISOString();

    // The trade row is the canonical fill record; if it fails, nothing else is written.
    started = true;
    const { data: trade, error: tradeErr } = await supabase
      .from('paper_trades')
      .insert([
        {
          user_id: userId,
          paper_account_id: account.id,
          symbol: fill.symbol,
          entry_time: now,
          entry_price: fill.fillPrice,
          quantity: fill.quantity,
          fees,
          slippage: fill.simulatedSlippage,
          signal_snapshot: intent.signalSnapshot ?? null,
          risk_snapshot: risk,
          thesis_snapshot: intent.aiExplanation ? { ai_explanation: intent.aiExplanation } : null,
        },
      ])
      .select('id')
      .single();
    if (tradeErr || !trade) return tradeErr ? afterError(tradeErr) : 'unsure';

    const { error: posErr } = await supabase.from('paper_positions').upsert(
      [
        {
          user_id: userId,
          paper_account_id: account.id,
          symbol: fill.symbol,
          quantity: next.quantity,
          average_price: next.average_price,
          opened_at: isReentry ? now : undefined,
          updated_at: now,
        },
      ],
      { onConflict: 'paper_account_id,symbol' },
    );
    if (posErr) {
      // A trade with no position is half a fill. If the position was refused, take back the one row
      // just written, so nothing is kept. If that cannot be done, or cannot be known, say so.
      if (afterError(posErr) === 'unsure') return 'unsure';
      const { error: undoErr } = await supabase.from('paper_trades').delete().eq('id', (trade as { id: string }).id);
      return undoErr ? 'unsure' : 'not_saved';
    }

    // The account is now right. The order line and the curve are a record beside it.
    const { error: orderErr } = await supabase.from('paper_orders').insert([
      {
        user_id: userId,
        paper_account_id: account.id,
        symbol: fill.symbol,
        side: fill.side,
        order_type: 'market',
        quantity: fill.quantity,
        status: 'filled',
        reason_code: intent.reasonCode,
        filled_at: now,
      },
    ]);
    // The code only: a message could carry a name into the logs.
    if (orderErr) console.warn(JSON.stringify({ event: 'lyra.paper_order_line_failed', code: orderErr.code ?? 'unknown' }));
    await snapshotEquity(supabase, userId, account);
    return { fill };
  } catch {
    return started ? 'unsure' : 'not_saved';
  }
}

interface SoldRow {
  quantity: number;
  exit_price: number | null;
  realised_pnl: number | null;
  exit_time: string | null;
  risk_snapshot?: unknown;
}

/** Bought before an order was placed, so the order is on it. A row with no time on it is older than any order. */
export const boughtBy = (buy: { entry_time?: string | null }, at: string) => !buy.entry_time || Date.parse(buy.entry_time) <= Date.parse(at);

/** The newest sales of a name that add up to `quantity` shares, at the price and profit that were saved. */
async function newestSales(supabase: ServerClient, accountId: string, symbol: string, quantity: number): Promise<{ quantity: number; proceeds: number; realisedPnl: number | null; rows: SoldRow[] } | 'unread'> {
  const sold = { quantity: 0, proceeds: 0, realisedPnl: 0 as number | null, rows: [] as SoldRow[] };
  if (!(quantity > 1e-9)) return sold;
  const read = await readTrades<SoldRow>((columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', accountId).eq('symbol', symbol), 'quantity, exit_price, realised_pnl, exit_time, risk_snapshot');
  if (!read) return 'unread';
  const closed = read.rows
    .filter((row) => row.exit_time && !isShort(row))
    .sort((a, b) => Date.parse(b.exit_time ?? '') - Date.parse(a.exit_time ?? ''));
  for (const row of closed) {
    if (sold.quantity >= quantity - 1e-9) break;
    sold.quantity += Number(row.quantity);
    sold.proceeds += Number(row.quantity) * Number(row.exit_price);
    // Saved with no profit when the share's splits could not be read: then the whole is not known either.
    sold.realisedPnl = sold.realisedPnl === null || row.realised_pnl === null ? null : sold.realisedPnl + Number(row.realised_pnl ?? 0);
    sold.rows.push(row);
  }
  return sold;
}

/** A sale a waiting order made (practice-orders.ts), dated the day its price was reached and not the day it was found. */
export interface OrderSale {
  id: string;
  /** The order sells the shares bought by then. Any bought since stay held. */
  placedAt: string;
  soldAt: string;
  /** It sold as that day opened. */
  atOpen?: boolean;
}
/** The reason kept on each trade an order sold, so a sale that stopped halfway can be finished and is never made twice. */
export const orderReason = (id: string) => `order:${id}`;

export type CloseNotKept = Exclude<SaveOutcome, 'saved'> | 'sale_dates';

function validSessionDate(day: string): boolean {
  const at = Date.parse(day);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === day;
}

export interface KeptClose {
  soldQuantity?: number;
  realisedPnl: number | null;
  exitPrice: number;
  currencyCost: number | null;
  beforeCurrencyCost?: BeforeCurrencyCost;
  /** The waiting order's own line was completed in the same save. */
  orderFilled?: true;
}

/** Sell everything held in one share, by hand. False: there is no account to save to. */
export interface SaleSelection { quantity: number; expectedShares: number; selectionId?: string }

/** A part sale as it was saved. `made` is null when a trade in it has no result. */
export interface SavedSale { symbol: string; quantity: number; price: number; made: number | null }

/**
 * The signed-in reader's part sale with this request's id. Null: there is none. 'unread': Lyra could not tell, or the
 * sale is there and its trades could not be read, so nobody may be told that nothing was sold. The order line keeps the id, and the order and the trades it closed are written in one step at the same instant
 * (save_practice_sale, migration 164). Never throws.
 */
export async function savedSale(selectionId: string): Promise<SavedSale | null | 'unread'> {
  try {
    const writer = await resolveWriter();
    if (!writer || writer === 'not_saved') return null;
    const { supabase, userId } = writer;
    const { data: line, error } = await supabase.from('paper_orders').select('symbol, quantity, filled_at').eq('id', selectionId).eq('user_id', userId).eq('side', 'sell').eq('status', 'filled').maybeSingle();
    if (error) return 'unread';
    if (!line?.filled_at) return null;
    const { data: closed, error: unread } = await supabase.from('paper_trades').select('exit_price, realised_pnl').eq('user_id', userId).eq('symbol', line.symbol).eq('exit_time', line.filled_at).eq('exit_reason', 'manual_close');
    if (unread || !closed?.length) return 'unread';
    const results = closed.map((row) => row.realised_pnl);
    return {
      symbol: String(line.symbol), quantity: Number(line.quantity), price: Number(closed[0]!.exit_price),
      made: results.some((result) => result === null) ? null : round2(results.reduce<number>((sum, result) => sum + Number(result), 0)),
    };
  } catch {
    return 'unread';
  }
}

export async function persistCloseIfAuthed(symbol: string, exitPrice: number, exitFee: number, priceDay: string | null, selection?: SaleSelection): Promise<false | CloseNotKept | KeptClose> {
  const writer = await resolveWriter().catch(() => 'not_saved' as const);
  if (!writer || writer === 'not_saved') return writer;
  const kept = await saveClose(writer, { symbol, exitPrice, exitFee, priceDay, ...selection });
  return kept === 'nothing_held' ? 'not_saved' : kept;
}

/**
 * Save a close for a signed-in reader: mark the open trade rows closed with their realised P/L,
 * take them off the position, then the sell line and a point on the equity curve.
 * Never throws. A saved close carries its realised P/L, from the reader's own rows.
 * Shares bought before practice trades paid the currency cost do not pay it on the way out either.
 *
 * Splits since each buy are counted, up to the day the sale's price is from: 10 shares at US$100 are 100 at US$10
 * after a 10-for-1. When they could not be read the sale is still saved, with no profit on it, and `realisedPnl` is
 * null: a made-up loss is never kept. The price paid and the number of shares stay as they were saved.
 *
 * By hand, everything held is sold and an order waiting to sell it is cancelled with it. With `order`, only the shares
 * that order was placed on are, and it waits while their splits cannot be read, since nobody pressed anything. Its fee
 * is worked out here, from the shares it sold.
 */
export async function saveClose({ supabase, userId }: PaperWriter, { symbol, exitPrice, exitFee, priceDay, order, quantity, expectedShares, selectionId }: { symbol: string; exitPrice: number; exitFee: number | null; priceDay: string | null; order?: OrderSale } & Partial<SaleSelection>): Promise<CloseNotKept | 'nothing_held' | KeptClose> {
  let started = false;
  try {
    if (quantity !== undefined || expectedShares !== undefined || selectionId !== undefined) {
      if (order || !selectionId || !quantity || !expectedShares || !Number.isFinite(quantity) ||
          !Number.isFinite(expectedShares) || quantity <= 0 || quantity >= expectedShares) return 'not_saved';
    }
    const account = await getOrCreateAccount(supabase, userId);
    if (!account || account === 'no_currency') return 'not_saved';
    const sym = symbol.toUpperCase();
    const now = new Date().toISOString();

    const openTrades = await readTrades<SavedBuy & { id: string; fees: number | null; risk_snapshot?: unknown }>(
      (columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', account.id).eq('symbol', sym).is('exit_time', null),
      `id, symbol, quantity, fees, risk_snapshot, ${BUY_COLUMNS}`,
    );
    if (!openTrades) return 'not_saved';

    const all = openTrades.rows.filter((row) => !isShort(row));
    const open = order ? all.filter((row) => boughtBy(row, order.placedAt)) : all;
    // Manual sales close every lot. Check the whole position before writing even the first exit.
    // A weekend buy can use Friday's price. Compare prices by session and events by timestamp.
    // A waiting order already has its own dated fill and only sells the lots it was placed on.
    if (!order && open.length) {
      const soldAt = Date.parse(now);
      if (!priceDay || !validSessionDate(priceDay) || priceDay > exchangeDay(new Date(soldAt), exchangeOf(sym))) return 'sale_dates';
      for (const buy of open) {
        const paidOn = buyDay(buy);
        if (!buy.entry_time || !paidOn || Date.parse(buy.entry_time) > soldAt || priceDay < paidOn) return 'sale_dates';
        // A missing legacy session can fall back to the recorded purchase day.
        // A contradictory session on a newer row needs reconciliation.
        if (buy.price_day != null && (!validSessionDate(buy.price_day) || buy.price_day !== paidOn)) return 'sale_dates';
      }
    }
    const staying = all.filter((row) => !open.includes(row));
    const openQty = open.reduce((sum, t) => sum + Number(t.quantity), 0);
    const stayingQty = staying.reduce((sum, t) => sum + Number(t.quantity), 0);
    const { data: held, error: heldErr } = await supabase.from('paper_positions').select('quantity').eq('paper_account_id', account.id).eq('symbol', sym).maybeSingle();
    if (heldErr) return 'not_saved';
    if (quantity !== undefined && expectedShares !== undefined && quantity < expectedShares) {
      // A split purchase, its remaining position and the sale receipt must commit together.
      // This operation is practice-only. There is no fallback to the legacy multi-write close.
      if (!selectionId || !priceDay || !held || !open.length || Math.abs(Number(held.quantity) - openQty) > 1e-8 ||
          !(exitPrice > 0) || !Number.isFinite(exitPrice) || exitFee === null || !Number.isFinite(exitFee) || exitFee < 0) return 'not_saved';
      const factors = allKnown(open.map((row) => buyBecame(row, priceDay, () => null))) ??
        await readTradeSplits([sym], sym).then((splits) => allKnown(open.map((row) => buyBecame(row, priceDay, splits))));
      if (!factors || factors.some((n) => !Number.isFinite(n) || n <= 0)) return 'not_saved';
      const adjusted = inLaterShares(open, factors);
      const total = adjusted.reduce((sum, row) => sum + row.quantity, 0);
      if (Math.abs(total - expectedShares) > 1e-8 || !(quantity < total) ||
          adjusted.some((row) => !Number.isFinite(row.entry_price) || row.entry_price <= 0 || !row.entry_time || row.fees === null)) return 'not_saved';
      const plan = planPracticeSale(adjusted.map((r) => ({ ...r, entry_time: r.entry_time ?? null })), quantity);
      if (!plan?.length) return 'not_saved';
      const byId = new Map(adjusted.map((r, index) => [r.id, { row: r, index }]));
      const priced = plan.map((piece) => {
        const { row, index } = byId.get(piece.id)!;
        const sold = Number(piece.sold.toFixed(10));
        const buy = open[index]!;
        const originalSold = piece.remaining ? Number((sold / factors[index]!).toFixed(10)) : Number(buy.quantity);
        const conversion = paysCurrencyCost(row) ? currencyCostOn(exitPrice, sym, account.currency, sold) : 0;
        if (conversion === null) throw Error('Unknown practice sale currency');
        return { id: row.id, sold, originalSold, originalPrice: Number(buy.entry_price),
          originalQuantity: Number(buy.quantity), entryFee: Number(buy.fees), conversion };
      });
      if (priced.some((p) => !(p.originalSold > 0) || p.originalSold > p.originalQuantity)) return 'not_saved';
      const allocation = pricePracticeSale(priced, quantity, exitPrice, exitFee);
      if (!allocation) return 'not_saved';
      const { pieces, net } = allocation;
      const cost = priced.reduce((sum, row) => sum + row.conversion, 0);
      const original = open.map((r, i) => ({ id: r.id, quantity: Number(r.quantity), fees: Number(r.fees),
        price: Number(r.entry_price), entered: r.entry_time, factor: factors[i] }));
      started = true;
      const { data, error } = await supabase.rpc('save_practice_sale', {
        p_account: account.id, p_symbol: sym, p_request: selectionId, p_price: exitPrice,
        p_quantity: quantity, p_fee: exitFee, p_expected: expectedShares, p_original: original, p_pieces: pieces,
      });
      // 23505: this same sale is there already, so "nothing was sold" would be false. `savedSale` finds it.
      if (error) return ['PGRST202', '42883', '22023', '40001', '42501'].includes(error.code) ? 'not_saved' : 'unsure';
      if (!data || data.saved !== true || Number(data.quantity) !== quantity || data.request !== selectionId) return 'unsure';
      const before = beforeCurrencyCost(sym, pieces.map(({ id }) => byId.get(id)!.row), account.currency);
      await snapshotEquity(supabase, userId, account).catch(() => undefined);
      // A buy sold in full keeps its own row and idea. Part of one is a new row, and the idea stays with the shares
      // still held, so that part's index price is kept beside it instead.
      const soldInFull = priced.filter((row) => row.originalSold === row.originalQuantity).map((row) => row.id);
      await noteIndexAtSale({ tradeIds: soldInFull, userId, symbol: sym, priceDay });
      const split = priced.find((row) => row.originalSold < row.originalQuantity);
      if (split) await notePartSale({ orderId: selectionId, ideaTradeId: split.id, soldInFull, userId, symbol: sym, priceDay });
      return { realisedPnl: round2(net), exitPrice, currencyCost: round2(cost), soldQuantity: quantity, ...(before ? { beforeCurrencyCost: before } : {}) };
    }
    // More shares held than there are open trades: an earlier close kept some of the sale and stopped. This
    // finishes it, and those shares keep the price and profit they were saved with.
    const earlier = await newestSales(supabase, account.id, sym, Number(held?.quantity ?? 0) - openQty - stayingQty);
    if (earlier === 'unread') return 'not_saved';
    if (order && open.length === 0 && earlier.quantity === 0) return 'nothing_held';
    const totalQty = openQty + earlier.quantity;
    const saleCost = (row: { quantity: number; risk_snapshot?: unknown }, price: number) => (paysCurrencyCost(row) ? currencyCostOn(price, sym, account.currency, Number(row.quantity)) : 0);
    // The splits are only read when one could be there: a day has passed between the buy's price and the sale's.
    const became = (row: SavedBuy, splitsOf: SplitsOf) => (priceDay ? buyBecame(row, priceDay, splitsOf) : soldBuyBecame(row, now, splitsOf));
    const splitsOf = await readTradeSplits(open.some((row) => became(row, () => null) === null) ? [sym] : [], sym);
    const factors = allKnown(open.map((row) => became(row, splitsOf)));
    if (order && !factors) return 'not_saved';
    const counted = factors && inLaterShares(open, factors);
    const charged = counted?.map((row) => ({ ...row, exitCurrencyCost: saleCost(row, exitPrice) ?? 0 })) ?? null;
    const soldQty = (counted ?? open).reduce((sum, row) => sum + Number(row.quantity), 0) + earlier.quantity;
    const fee = exitFee ?? commissionFor(round2(exitPrice * soldQty));
    const realisedRows = charged && realisedForClose(charged, exitPrice, totalQty > 0 ? (fee * openQty) / totalQty : fee);
    const result = (): KeptClose => {
      const before = beforeCurrencyCost(sym, [...open, ...earlier.rows], account.currency);
      return {
        // Worked out on the value sold, so it is not known either when the number of shares is not.
        currencyCost: charged && round2(charged.reduce((sum, row) => sum + row.exitCurrencyCost, 0) + earlier.rows.reduce((sum, row) => sum + (saleCost(row, Number(row.exit_price)) ?? 0), 0)),
        ...(before ? { beforeCurrencyCost: before } : {}),
        realisedPnl: realisedRows && earlier.realisedPnl !== null ? round2(realisedRows.reduce((sum, pnl) => sum + pnl, earlier.realisedPnl)) : null,
        // One price for the whole close: the average, when part of it was sold earlier at another one.
        exitPrice: earlier.quantity ? Math.round(((earlier.proceeds + (soldQty - earlier.quantity) * exitPrice) / soldQty) * 10_000) / 10_000 : exitPrice,
      };
    };

    // All of it or none (migration 174). A sale an older version left half saved is finished by the steps below instead.
    if (open.length && held && earlier.quantity === 0 && Math.abs(Number(held.quantity) - openQty - stayingQty) <= 1e-8) {
      started = true;
      const results = new Map(open.map((row, i) => [row.id, realisedRows ? realisedRows[i]! : null]));
      const { data, error: closeErr } = await supabase.rpc('save_practice_close', {
        p_account: account.id, p_symbol: sym, p_price: exitPrice, p_quantity: soldQty,
        p_lots: all.map((row) => ({ id: row.id, quantity: row.quantity, fees: row.fees, price: row.entry_price, entered: row.entry_time, sold: results.has(row.id), pnl: results.get(row.id) ?? null })),
        ...(order ? { p_order: order.id, p_sold_at: order.soldAt } : {}),
      });
      if (!closeErr) {
        if ((data as { saved?: boolean } | null)?.saved !== true) return 'unsure';
        // The sale is kept, so a missed point on the line does not undo it.
        await snapshotEquity(supabase, userId, account).catch(() => undefined);
        await noteIndexAtSale({ tradeIds: open.map((trade) => trade.id), userId, symbol: sym, priceDay, atOpen: order?.atOpen });
        return { ...result(), ...(order ? { orderFilled: true as const } : {}) };
      }
      // Until 174 is applied the function is not there, nothing was written, and the steps below save it.
      if (closeErr.code !== 'PGRST202' && closeErr.code !== '42883') return afterError(closeErr);
      started = false;
    }

    for (const [i, t] of open.entries()) {
      const { error: rowErr } = await supabase
        .from('paper_trades')
        .update({ exit_time: order?.soldAt ?? now, exit_price: exitPrice, realised_pnl: realisedRows ? realisedRows[i] : null, exit_reason: order ? orderReason(order.id) : 'manual_close' })
        .eq('id', t.id);
      // The first row refused means nothing has changed. After that, part of the close is kept.
      if (rowErr) return started ? 'unsure' : afterError(rowErr);
      started = true;
    }

    const paid = staying.reduce((sum, row) => sum + Number(row.quantity) * Number(row.entry_price), 0);
    const { error: posErr } = staying.length
      ? await supabase.from('paper_positions').update({ quantity: stayingQty, average_price: Math.round((paid / stayingQty) * 10_000) / 10_000, updated_at: now }).eq('paper_account_id', account.id).eq('symbol', sym)
      : await supabase.from('paper_positions').delete().eq('paper_account_id', account.id).eq('symbol', sym);
    if (posErr) return started ? 'unsure' : afterError(posErr);
    started = true;

    // An order's own line says what it sold. A sale by hand has none yet.
    if (!order) {
      const { error: orderErr } = await supabase.from('paper_orders').insert([
        { user_id: userId, paper_account_id: account.id, symbol: sym, side: 'sell', order_type: 'market', quantity: soldQty, status: 'filled', reason_code: 'manual_close', filled_at: now },
      ]);
      if (orderErr) console.warn(JSON.stringify({ event: 'lyra.paper_order_line_failed', code: orderErr.code ?? 'unknown' }));
      // Refused, it is found out on the next visit, as none of the shares it was placed on are held (practice-orders.ts).
      await supabase.from('paper_orders').update({ status: 'cancelled', updated_at: now }).eq('paper_account_id', account.id).eq('symbol', sym).eq('side', 'sell').eq('status', 'open').is('filled_at', null);
    }
    await snapshotEquity(supabase, userId, account);
    // Last, because it can wait on an outside price and the sale is already kept.
    await noteIndexAtSale({ tradeIds: open.map((trade) => trade.id), userId, symbol: sym, priceDay, atOpen: order?.atOpen });
    return result();
  } catch {
    return started ? 'unsure' : 'not_saved';
  }
}

interface OrderLine {
  id: string;
  symbol: string;
  quantity: number;
  status: string;
  reason_code: string | null;
  filled_at: string | null;
  created_at: string;
}
/** One line of paper_orders for a limit buy, waiting or over. */
export interface LimitRow extends OrderLine {
  sells: null;
  opens?: undefined;
  limit_price: number;
  /** What the reader wrote about it when they placed it. Null when they skipped it. */
  reason: ReasonGiven | null;
}
/** One for a sale that waits, or did: the prices it uses are there, and the other is not. */
export interface SaleRow extends OrderLine {
  sells: SellKind;
  opens?: undefined;
  limit_price: number | null;
  stop_price: number | null;
}
/** One for a buy that waits for the open, or did, with what was kept when it was made. Null: that could not be read, so it is not bought. */
export interface OpenRow extends OrderLine {
  sells: null;
  opens: true;
  limit_price: null;
  placed: PlacedBuy | null;
}
export type OrderRow = LimitRow | SaleRow | OpenRow;
/** Every column: naming `placed` would fail each read of an order until migration 178 is applied. */
export const ORDER_COLUMNS = '*';
/** Whether a saved line is an order a person placed. Any other market line is a record beside a trade. */
export const isOrder = (line: { order_type: string; reason_code: string | null }): boolean => (SELL_KINDS as readonly string[]).includes(line.order_type) || line.reason_code === OPEN_TICKET;

/** A saved line as this app writes one. */
export function orderRowOf(saved: unknown): OrderRow {
  const { side, order_type, limit_price, stop_price, placed, ...line } = saved as Omit<OrderLine, 'quantity'> & { quantity: number | string; side: string; order_type: SellKind; limit_price: number | string | null; stop_price: number | string | null; placed?: unknown };
  const row = { ...line, quantity: Number(line.quantity) };
  if (line.reason_code === OPEN_TICKET) return { ...row, sells: null, opens: true, limit_price: null, placed: placedOf(placed) };
  const price = (value: number | string | null) => (value === null || value === undefined ? null : Number(value));
  return side === 'sell' ? { ...row, sells: order_type, limit_price: price(limit_price), stop_price: usesStop(order_type) ? price(stop_price) : null } : { ...row, sells: null, limit_price: Number(limit_price), reason: limitReasonOf(placed) };
}

/** The orders still waiting, oldest first. Null when they could not be read, which is never "there are none". */
export async function readWaiting(supabase: ServerClient, accountId: string): Promise<OrderRow[] | null> {
  const { data, error } = await supabase.from('paper_orders').select(ORDER_COLUMNS).eq('paper_account_id', accountId).eq('status', 'open').order('created_at', { ascending: true });
  return error ? null : (data ?? []).filter(isOrder).map(orderRowOf);
}

/**
 * Whether an order was ever placed in the account, whatever became of it: a limit, or a buy that waited for the open.
 * A buy made at once is counted by its trade. Null: it could not be read.
 */
async function everOrdered(supabase: ServerClient, accountId: string): Promise<boolean | null> {
  const { data, error } = await supabase.from('paper_orders').select('order_type, reason_code').eq('paper_account_id', accountId);
  return error ? null : (data ?? []).some(isOrder);
}

function waitingLines(rows: OrderRow[], currency: string, rates: PaperRates, companyOf: (symbol: string) => string | undefined): Pick<PaperAccountSummary, 'waiting' | 'setAside'> {
  if (rows.length === 0) return {};
  const waiting = rows.map((row): WaitingLine => {
    const own = tradingCurrency(row.symbol);
    const line = { id: row.id, symbol: row.symbol, quantity: row.quantity, limit: row.limit_price, currency: own, endsOn: orderDays(row.symbol, row.created_at).endsOn };
    // A sale keeps no cash back: what it sells is in the shares already.
    if (row.sells) return { ...line, sells: row.sells, ...(row.stop_price === null ? {} : { stop: row.stop_price }), setAside: 0 };
    const perUnit = rates.perUnit(row.symbol);
    const price = row.opens ? row.placed && aboutAtOpen(row.placed.price) : row.limit_price;
    const setAside = perUnit === null || price === null ? null : setAsideFor(row.quantity, price, { perUnit, changes: changesMoney(own, currency) === true });
    if (!row.opens) return { ...line, setAside };
    const company = companyOf(row.symbol);
    return { ...line, opens: nextOpen(row.symbol, row.created_at, new Date()), ...(company ? { company } : {}), setAside };
  });
  return { waiting, setAside: round2(waiting.reduce((sum, order) => sum + (order.setAside ?? 0), 0)) };
}

export async function readPersistedSummary(
  supabase: ServerClient,
  userId: string,
  account: PaperAccount,
  selling?: string,
): Promise<PaperAccountSummary | null> {
  const data = await getDashboardData();
  const signalOf = (symbol: string) => data.signals.find((s) => s.symbol === symbol);

  const [posRes, tradeRes, snapRes, waitingRows] = await Promise.all([
    supabase.from('paper_positions').select('symbol, quantity, average_price').eq('paper_account_id', account.id),
    readTrades<ShortRow>((columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', account.id), `id, symbol, quantity, fees, exit_time, exit_price, exit_reason, realised_pnl, risk_snapshot, ${BUY_COLUMNS}`),
    supabase
      .from('paper_equity_snapshots')
      .select('equity, captured_at')
      .eq('paper_account_id', account.id)
      // The newest ones: an account with more points than this would otherwise end its line on an old one.
      .order('captured_at', { ascending: false })
      .limit(120),
    readWaiting(supabase, account.id),
  ]);
  // If the core reads errored (RLS/network), null says it could not be read: never an empty account
  // that looks like data loss.
  if (posRes.error || !tradeRes || !waitingRows) return null;
  const posRows = posRes.data;
  const shortRows = tradeRes.rows.filter(isShort);
  const tradeRows = tradeRes.rows.filter((row) => !isShort(row));
  // Read newest first, drawn oldest first.
  const snapRows = [...((snapRes.data ?? []) as Array<{ equity: number; captured_at: string }>)].reverse();

  // Fees on still-OPEN entries reduce unrealised P/L; closed entries' fees are already in realised_pnl.
  const feesBySymbol: Record<string, number> = {};
  for (const t of tradeRows) {
    if (!t.exit_time) feesBySymbol[t.symbol] = round2((feesBySymbol[t.symbol] ?? 0) + (t.fees ?? 0));
  }

  const currency = account.currency.toUpperCase();
  const openRows = tradeRows.filter((t) => !t.exit_time);
  // The day a share's mark is from. Null with no mark: it is then valued at what was paid, and no split is asked about.
  const markDay = (symbol: string) => {
    const signal = signalOf(symbol);
    return signal && markPrice(signal) ? priceDayOf(signal) ?? exchangeDay(new Date(), exchangeOf(symbol)) : null;
  };
  const became = (row: SavedBuy, splitsOf: SplitsOf) => {
    const day = markDay(row.symbol);
    return day ? buyBecame(row, day, splitsOf) : 1;
  };
  const askSplits = [
    ...[...openRows, ...shortRows.filter((row) => !row.exit_time)].filter((row) => became(row, () => null) === null),
    ...tradeRows.filter((row) => row.exit_time && (row.realised_pnl ?? null) === null),
  ].map((row) => row.symbol);
  const [rates, splitsOf] = await Promise.all([
    paperRates([...((posRows ?? []) as DbPosition[]), ...tradeRows, ...shortRows, ...waitingRows].map((row) => row.symbol), currency),
    readTradeSplits(askSplits, selling),
  ]);
  const heldSplitsUnread = new Set<string>();
  const positions = ((posRows ?? []) as DbPosition[]).map((p) => {
    const saved = { symbol: p.symbol, quantity: Number(p.quantity), average_price: Number(p.average_price) };
    const buys = openRows.filter((row) => row.symbol === p.symbol);
    const held = heldInLaterShares(saved, buys, buys.map((row) => became(row, splitsOf)));
    if (!held) heldSplitsUnread.add(p.symbol);
    return held ?? saved;
  });
  const { rows: closed, unknown: closedSplitsUnread } = withResults(tradeRows.filter((t) => t.exit_time), currency, splitsOf);
  const inOwnCurrency = [...closed, ...shortRows.filter((row) => row.exit_time)].flatMap((t) => {
    const rate = rates.perUnit(t.symbol);
    return rate === null ? [] : [{ ...t, realised_pnl: Number(t.realised_pnl ?? 0) * rate }];
  });

  const startingCash = Number(account.starting_cash) || DEFAULT_PAPER_STARTING_CASH;
  const shorts = shortFigures(shortRows, { currency, rates, priceOf: (symbol) => markPrice(signalOf(symbol)), became: (row) => became(row, splitsOf) });
  // Only a short whose price jumped can take the cash below nought. It goes by the cash as that one closed, so selling a
  // share afterwards does not lift it.
  const results = new Map(closed.map((row) => [row.id, row]));
  const withResult = tradeRes.rows.map((row) => results.get(row.id) ?? row);
  const jumped = new Set(shorts.ends.filter((end) => end.jumped).map((end) => end.id));
  const standing = standingOf(shortRows.filter((row) => jumped.has(row.id)).map((row) => ({ symbol: row.symbol, closedAt: row.exit_time!, cashAfter: keptCash(row) ?? cashAfter(row, withResult, startingCash, rates.perUnit) })));

  const summary = withPriceSessions(rollupPersisted({
    positions,
    feesBySymbol,
    // A price from after a split that could not be read is not set against what was paid before it.
    priceOf: (symbol) => (heldSplitsUnread.has(symbol) ? 0 : markPrice(signalOf(symbol))),
    heldSplitsUnread,
    closedSplitsUnread,
    startingCash,
    equityCurve: snapRows.map((s) => Number(s.equity)),
    equityTo: snapRows.at(-1)?.captured_at,
    fillCount: tradeRows.length + shortRows.length,
    shorts,
    standing,
    closedRealisedPnls: closedRoundTrips(inOwnCurrency),
    openRows: openRows.map((row) => ({ ...row, quantity: Number(row.quantity) * (became(row, splitsOf) ?? 1) })),
    closedBeforeCurrencyCost: new Set(inOwnCurrency.filter((t) => !isShort(t) && beforeCurrencyCost(t.symbol, [t], currency)).map((t) => `${t.symbol}|${t.exit_time}`)).size,
    closedNotCounted: closed.filter((t) => rates.perUnit(t.symbol) === null).map((t) => t.symbol),
    rates,
    currency,
  }), data);
  // Asked only where nothing else says so: a trade or a waiting order already fixes what the account starts with.
  const ordered = tradeRes.rows.length === 0 && waitingRows.length === 0 && await everOrdered(supabase, account.id);
  return {
    ...summary, ...waitingLines(waitingRows, currency, rates, (symbol) => signalOf(symbol)?.companyName), ...(ordered ? { ordered } : {}),
    ...(tradeRes.sides ? { shortsKept: true as const } : {}), ...(/ \d{4}$/.test(account.name ?? '') ? { startedAgain: true as const } : {}),
  };
}

/**
 * The practice account to show: the reader's own when they are signed in, an empty one marked signedOut
 * when nobody is, and null when it could not be read. On a site with no accounts at all it is the book
 * the reader's browser sent (device-book.ts). `selling`: the share about to be sold, whose splits are then asked for again (trade-splits-read.ts).
 */
export async function getPaperAccountSummaryAuthAware(selling?: string): Promise<PaperAccountSummary | null> {
  return inTime(readSummary(selling), null);
}

async function readSummary(selling?: string): Promise<PaperAccountSummary | null> {
  const hasAccounts = siteHasAccounts();
  try {
    const writer = await resolveWriter();
    if (writer === 'not_saved') return null;
    if (writer) {
      const account = await getOrCreateAccount(writer.supabase, writer.userId);
      if (account === 'no_currency') return { ...emptyPaperAccountSummary(), needsCurrency: true };
      return account ? await readPersistedSummary(writer.supabase, writer.userId, account, selling) : null;
    }
  } catch {
    return hasAccounts ? null : getInMemorySummary(selling);
  }
  // It says nobody is signed in, so the page can say a fill made now is not saved. The pretend money is US dollars, as it is for anyone with no cash saved.
  return hasAccounts ? { ...emptyPaperAccountSummary(), currency: 'USD', signedOut: true } : getInMemorySummary(selling);
}
