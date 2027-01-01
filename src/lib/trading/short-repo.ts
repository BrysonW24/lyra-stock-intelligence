/**
 * Reading and closing the pretend shorts of a signed-in reader. A short is one row of paper_trades (short-figures.ts), so
 * opening one and closing one are each a single write: all of it is kept or none is. Nothing here can reach a broker.
 */
import { exchangeOf } from '@/lib/market-calendar';
import { readDayBars, type DayBar } from '@/lib/market/day-bars';
import { closingOf } from './order-rules';
import { BUY_COLUMNS, snapshotEquity, type PaperAccount, type PaperWriter } from './paper-account-repo';
import { paperRates } from './paper-money';
import { BOUGHT_BACK, cashAfter, CLOSED_ITSELF, keptCash, saleOf, type CashRow, type ShortRow } from './short-figures';
import { inLaterShares, lostAt, setAsideForShort, workOutShort, type ShortAnswer, type ShortClosing, type ShortSale } from './short-rules';
import { isShort, readTrades } from './trade-sides';
import { buyBecame, buyDay, exchangeDay, plusDays, sharesBecame, type SplitsOf } from './trade-splits';
import { readTradeSplits } from './trade-splits-read';

export const SHORT_COLUMNS = `id, paper_account_id, symbol, quantity, fees, exit_time, exit_price, exit_reason, realised_pnl, risk_snapshot, ${BUY_COLUMNS}`;
export interface SavedShort extends ShortRow {
  paper_account_id: string;
}

/** Every short still open in the account. None before migration 182. Null: they could not be read, which is never "there are none". */
export async function readOpenShorts({ supabase }: PaperWriter, accountId: string): Promise<SavedShort[] | null> {
  const read = await readTrades<SavedShort>((columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', accountId).is('exit_time', null), SHORT_COLUMNS);
  return read && read.rows.filter(isShort);
}

/** One short, open or over. Null: they have none by that id. */
export async function readShort({ supabase, userId }: PaperWriter, id: string): Promise<SavedShort | null | 'unread'> {
  const read = await readTrades<SavedShort>((columns) => supabase.from('paper_trades').select(columns).eq('user_id', userId).eq('id', id).limit(1), SHORT_COLUMNS);
  return read ? read.rows.find(isShort) ?? null : 'unread';
}

export interface WorkedShort {
  /** Null: the source of prices did not answer, so nothing is known. */
  answer: ShortAnswer | null;
  /** Finished days only, oldest first, in today's shares. */
  days: DayBar[];
  /** How many shares one of them is today. Null when its splits could not be read. */
  became: number | null;
  /** The sale in today's shares, or as it was made when those are not known. */
  sale: ShortSale;
  splitsOf: SplitsOf;
}

/** The last day an earlier visit had looked at, kept with the trade: the source gives a year of days, and a short has no end. */
const checkedTo = (row: ShortRow) => {
  const kept = (row.risk_snapshot as { checked_to?: unknown } | null | undefined)?.checked_to;
  return typeof kept === 'string' ? kept : null;
};

/**
 * A short is opened at the last price. Were that day's own prices well away from what was saved, the split record and the
 * prices would not agree, and a closing worked out from them would be made up.
 */
function agrees(row: ShortRow, sale: ShortSale, days: readonly DayBar[]): boolean {
  const day = days.find((one) => one.date === buyDay(row));
  return !day?.range || (sale.price >= day.range.low * 0.95 && sale.price <= day.range.high * 1.05);
}

/** `asked`: the splits are read again whatever is kept, since what a closing saves is kept for good. */
export async function workOut(row: ShortRow, account: Pick<PaperAccount, 'currency'>, now: Date, asked = false): Promise<WorkedShort> {
  const today = exchangeDay(now, exchangeOf(row.symbol));
  const mayHaveSplit = buyBecame(row, today, () => null) === null;
  const [bars, splitsOf] = await Promise.all([readDayBars(row.symbol, '1y'), readTradeSplits(mayHaveSplit ? [row.symbol] : [], asked ? row.symbol : undefined)]);
  const read = bars.status === 'read' ? { days: bars.days, lastDayFinished: bars.lastDayFinished } : { days: [], lastDayFinished: true };
  const known = buyBecame(row, today, splitsOf);
  const sale = saleOf(row, account.currency);
  const counted = inLaterShares(sale, known ?? 1);
  const became = known !== null && agrees(row, counted, read.days) ? known : null;
  return {
    answer: bars.status === 'unread' ? null : workOutShort({ symbol: row.symbol, openedAt: row.entry_time ?? '', sale, checkedTo: checkedTo(row) }, read, became, now),
    days: read.lastDayFinished ? read.days : read.days.slice(0, -1),
    became, sale: counted, splitsOf,
  };
}

/** Kept once in this many days, so most visits write nothing. Well inside the year of days the source gives. */
const KEEP_EVERY_DAYS = 30;

/** Remember how far a short has been looked at. A miss only means those days are looked at again. */
export async function keepCheckedTo({ supabase, userId }: PaperWriter, row: ShortRow, day: string | null): Promise<void> {
  const before = checkedTo(row) ?? buyDay(row);
  if (!day || (before && day < plusDays(before, KEEP_EVERY_DAYS))) return;
  await supabase.from('paper_trades').update({ risk_snapshot: { ...(row.risk_snapshot as object | null), checked_to: day } }).eq('id', row.id).eq('user_id', userId).is('exit_time', null);
}

/** What it lost, in the share's own currency, and whether that is more than was set aside. */
export const lossOf = (sale: ShortSale, each: number) => {
  const lost = lostAt(sale, each);
  return { lost, jumped: lost - setAsideForShort(sale) >= 0.005 };
};

/** The practice cash once this short had closed: as kept with it, or worked out from the account's trades. Null when it is not known. */
export async function cashOnceClosed({ supabase }: PaperWriter, account: Pick<PaperAccount, 'id' | 'starting_cash' | 'currency'>, row: SavedShort): Promise<number | null> {
  const kept = keptCash(row);
  if (kept !== null) return kept;
  const trades = await readTrades<CashRow>((columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', account.id), 'id, symbol, quantity, entry_price, entry_time, exit_time, fees, realised_pnl');
  if (!trades) return null;
  const { perUnit } = await paperRates(trades.rows.map((one) => one.symbol), account.currency.toUpperCase());
  return cashAfter(row, trades.rows.map((one) => (one.id === row.id ? row : one)), Number(account.starting_cash), perUnit);
}

/**
 * Close one. `closing` is the day it closed itself, and without it the person bought it back now at `each`. It is written
 * only while the row is still open, so two visits at once close it once. `othersChecked`: every other short and order was
 * looked at. One that was not may turn out to have closed or been bought before this, so the cash this left is then worked
 * out each time it is asked for and never kept. False: it was not saved, so it is still open.
 */
export async function closeShort(writer: PaperWriter, account: PaperAccount, row: SavedShort, worked: Pick<WorkedShort, 'sale' | 'splitsOf'>, how: { closing: ShortClosing } | { each: number }, now: Date, othersChecked: boolean): Promise<boolean> {
  const { supabase, userId } = writer;
  const each = 'closing' in how ? how.closing.price : how.each;
  // The price is kept in the shares of its own day, which later splits are then counted from.
  const since = 'closing' in how ? sharesBecame(row.symbol, how.closing.on, exchangeDay(now, exchangeOf(row.symbol)), worked.splitsOf) : 1;
  if (since === null) return false;
  const { lost, jumped } = lossOf(worked.sale, each);
  const over = {
    exit_time: 'closing' in how ? closingOf(how.closing.on, row.symbol) : now.toISOString(),
    exit_price: since === 1 ? each : Number((each * since).toFixed(4)),
    realised_pnl: -lost,
    exit_reason: 'closing' in how ? CLOSED_ITSELF : BOUGHT_BACK,
  };
  // Only a jump can take the cash below nought. What was left is kept at today's exchange rate, so a later one never changes the answer.
  const left = jumped && othersChecked ? await cashOnceClosed(writer, account, { ...row, ...over }).catch(() => null) : null;
  const { data, error } = await supabase.from('paper_trades').update({
    ...over, ...(left === null ? {} : { risk_snapshot: { ...(row.risk_snapshot as object | null), cash_after: left } }),
  }).eq('id', row.id).eq('user_id', userId).is('exit_time', null).select('id');
  if (error) return false;
  // Another visit closed it between the read and this, which is as good.
  if (data?.length) await snapshotEquity(supabase, userId, account);
  return true;
}
