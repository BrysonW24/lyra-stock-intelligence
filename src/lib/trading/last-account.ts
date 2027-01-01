/** The practice account before the one in use, for a person who has started again. It is kept as it ended, and nothing in it changes. */
import { exchangeOf } from '@/lib/market-calendar';
import { readAccount, resolveWriter, type PaperAccount } from './paper-account-repo';
import { paperRates } from './paper-money';
import { lostOnShorts, type LastAccount } from './short-rules';
import { isShort, readTrades } from './trade-sides';
import { exchangeDay } from './trade-splits';

interface Ended extends PaperAccount {
  current_cash: number;
  updated_at: string;
}

/** Null when there is none, or it could not be read. */
export async function readLastAccount(): Promise<LastAccount | null> {
  const reader = await resolveWriter();
  if (!reader || reader === 'not_saved') return null;
  const { supabase, userId } = reader;
  const [{ data: inUse }, { data: all }] = await Promise.all([
    readAccount(supabase, userId),
    supabase.from('paper_accounts').select('id, name, starting_cash, current_cash, currency, updated_at').eq('user_id', userId).order('name', { ascending: false }).order('created_at', { ascending: true }).limit(50),
  ]);
  // Two of one name are one account opened twice at once, and only the older was ever used.
  const last = ((all ?? []) as Ended[]).find((one) => inUse && (one.name ?? '') < ((inUse as PaperAccount).name ?? ''));
  if (!last) return null;
  const trades = await readTrades<{ id: string; symbol: string; realised_pnl: number | null }>((columns) => supabase.from('paper_trades').select(columns).eq('paper_account_id', last.id), 'id, symbol, realised_pnl');
  if (!trades) return null;
  const shorts = trades.rows.filter(isShort);
  const currency = last.currency.toUpperCase();
  const { perUnit } = await paperRates(shorts.map((row) => row.symbol), currency);
  const made = shorts.map((row) => ({ id: row.id, symbol: row.symbol, made: Number(row.realised_pnl ?? 0) * (perUnit(row.symbol) ?? 0) })).sort((a, b) => a.made - b.made);
  return { endedOn: exchangeDay(new Date(last.updated_at), exchangeOf('CBA.AX')), worth: Number(last.current_cash), currency, lost: lostOnShorts(made), shortId: made[0] && made[0].made < 0 ? made[0].id : null };
}
