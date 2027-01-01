/** What the practice account's line is drawn from, read for the signed-in reader alone. Server only. Nothing is written. */
import { tradingCurrency } from '@/lib/fx';
import { exchangeOf } from '@/lib/market-calendar';
import { readDailyCloses } from '@/lib/market/daily-closes';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { accountLine, covers, fillsOf, sessionOf, type AccountLineReply, type HeldLine, type LineTrade } from './account-line';
import { inTime, readAccount, resolveWriter, withResults } from './paper-account-repo';
import { paperRates } from './paper-money';
import { isShort, readTrades } from './trade-sides';
import { buyBecame, exchangeDay, soldBuyBecame, type SavedBuy } from './trade-splits';
import { readTradeSplits } from './trade-splits-read';

/** Each share is a read of its daily prices, so an account that has traded more names than this gets no line. */
export const MOST_SHARES = 60;
/** The source's own year starts a few days inside twelve months, so an older first trade asks for the long read. */
const YEAR_READ_DAYS = 350;

const COLUMNS = 'symbol, quantity, fees, exit_time, exit_price, realised_pnl, risk_snapshot, entry_time, entry_price, price_day:signal_snapshot->>priceDay';
interface TradeRow extends SavedBuy {
  fees: number | null;
  exit_time: string | null;
  exit_price: number | null;
  realised_pnl: number | null;
  risk_snapshot?: unknown;
  side?: string | null;
}

const NOTHING: AccountLineReply = { line: null, why: 'none', fills: [], held: {} };

/** A share still held, from its first buy, in today's shares. */
function heldLine(trades: LineTrade[], series: IndexSeries): HeldLine {
  const buys = trades.map(({ symbol, boughtAt, quantity, price, became }) => ({ day: sessionOf(boughtAt, symbol), quantity: quantity * became, price: price / became }));
  const first = buys.reduce((least, { day }) => (day < least ? day : least), buys[0]!.day);
  const from = Math.max(0, series.dates.filter((day) => day <= first).length - 1);
  return { dates: series.dates.slice(from), closes: series.closes.slice(from), buys };
}

/** Null when the account could not be read, which is never "there are no trades". */
export async function readAccountLine(now: Date = new Date()): Promise<AccountLineReply | null> {
  return inTime(readLine(now).catch(() => null), null);
}

async function readLine(now: Date): Promise<AccountLineReply | null> {
  const reader = await resolveWriter();
  if (reader === 'not_saved') return null;
  if (!reader) return NOTHING;
  const { data: account, error } = await readAccount(reader.supabase, reader.userId);
  if (error) return null;
  if (!account) return NOTHING;
  const read = await readTrades<TradeRow>((columns) => reader.supabase.from('paper_trades').select(columns).eq('paper_account_id', account.id).order('entry_time', { ascending: true }), COLUMNS);
  if (!read) return null;
  const { rows } = read;
  if (rows.length === 0) return NOTHING;
  const symbols = [...new Set(rows.map((row) => row.symbol))];
  if (symbols.length > MOST_SHARES) return { ...NOTHING, why: 'many' };

  const currency = String(account.currency).toUpperCase();
  const today = (symbol: string) => exchangeDay(now, exchangeOf(symbol));
  const first = rows.reduce((least, row) => Math.min(least, Date.parse(row.entry_time ?? '') || now.getTime()), now.getTime());
  const range = now.getTime() - first < YEAR_READ_DAYS * 86_400_000 ? '1y' : '5y';
  const [rates, splitsOf, series] = await Promise.all([
    paperRates(symbols, currency),
    // A share bought today has no split to ask about.
    readTradeSplits(rows.filter((row) => buyBecame(row, today(row.symbol), () => null) === null).map((row) => row.symbol)),
    Promise.all(symbols.map(async (symbol) => [symbol, await readDailyCloses(symbol, range)] as const)),
  ]);
  const closes: Record<string, IndexSeries> = Object.fromEntries(series.flatMap(([symbol, one]) => (one ? [[symbol, { dates: one.dates, closes: one.closes }]] : [])));
  const { rows: sold, unknown } = withResults(rows.filter((row) => row.exit_time), currency, splitsOf);

  const noPrices = new Set<string>();
  const noSplits = new Set<string>(unknown);
  const trades = [...rows.filter((row) => !row.exit_time), ...sold].flatMap((row): LineTrade[] => {
    const own = closes[row.symbol];
    const price = Number(row.entry_price);
    if (!own || !row.entry_time || !(price > 0) || !covers(own, { symbol: row.symbol, boughtAt: row.entry_time, soldAt: row.exit_time }, today(row.symbol))) {
      noPrices.add(row.symbol);
      return [];
    }
    const became = buyBecame(row, own.dates[own.dates.length - 1]!, splitsOf);
    if (became === null) {
      noSplits.add(row.symbol);
      return [];
    }
    const quantity = Number(row.quantity);
    const factor = row.exit_time ? soldBuyBecame(row, row.exit_time, splitsOf) : null;
    return [{
      symbol: row.symbol, currency: tradingCurrency(row.symbol), quantity, price, fees: Number(row.fees ?? 0), boughtAt: row.entry_time, became, ...(isShort(row) ? { short: true as const } : {}),
      sold: row.exit_time ? { at: row.exit_time, price: Number(row.exit_price) > 0 ? Number(row.exit_price) : null, made: Number(row.realised_pnl), quantity: factor === null ? null : quantity * factor } : null,
    }];
  });

  const held: Record<string, HeldLine> = {};
  for (const symbol of new Set(rows.filter((row) => !row.exit_time && !isShort(row)).map((row) => row.symbol))) {
    // A name with one buy left out would show a price paid that is not the whole holding's.
    if (!noPrices.has(symbol) && !noSplits.has(symbol)) held[symbol] = heldLine(trades.filter((trade) => trade.symbol === symbol && !trade.sold && !trade.short), closes[symbol]!);
  }
  const noRates = symbols.filter((symbol) => rates.perUnit(symbol) === null);
  const reply = (why: AccountLineReply['why'], names: Iterable<string>): AccountLineReply => ({ line: null, why, names: [...names], fills: [], held });
  if (noPrices.size) return reply('prices', noPrices);
  if (noSplits.size) return reply('splits', noSplits);
  if (noRates.length) return reply('rates', noRates);
  const line = accountLine(trades, closes, (symbol) => rates.perUnit(symbol)!);
  return line ? { line, fills: fillsOf(trades), held } : reply('new', []);
}
