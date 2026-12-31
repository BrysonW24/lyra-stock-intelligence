/**
 * Saves the sales of a broker file in the reader's own `sold_lots`. A read failure or a confirmed rejection returns null.
 * A lost write receipt returns uncertain symbols so the reader can check before retrying.
 * Reads and writes go through the RLS client. A row is only ever added or marked undone.
 */
import type { createSupabaseServerClient } from '@/lib/supabase/server';
import { fetchAllRows } from '@/lib/supabase/paging';
import { planBrokerImport, type SalesPlan, type SoldLot, type StoredLot } from '@/lib/true-return/sold-lots';

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

export interface Row {
  id: string;
  symbol: string;
  currency: string;
  quantity: number | string;
  bought_on: string | null;
  cost: number | string | null;
  sold_on: string;
  proceeds: number | string;
  trade_number: string | null;
  fingerprint: string;
  piece: number;
}

export const fromRow = (row: Row): StoredLot => ({
  id: row.id,
  symbol: row.symbol,
  currency: row.currency,
  quantity: Number(row.quantity),
  boughtOn: row.bought_on,
  cost: row.cost === null ? null : Number(row.cost),
  soldOn: row.sold_on,
  proceeds: Number(row.proceeds),
  tradeNumber: row.trade_number,
  fingerprint: row.fingerprint,
  piece: row.piece,
});

const toRow = (lot: SoldLot, userId: string) => ({
  user_id: userId,
  symbol: lot.symbol,
  currency: lot.currency,
  quantity: lot.quantity,
  bought_on: lot.boughtOn,
  cost: lot.cost,
  sold_on: lot.soldOn,
  proceeds: lot.proceeds,
  source: 'import',
  trade_number: lot.tradeNumber,
  fingerprint: lot.fingerprint,
  piece: lot.piece,
});

/** Ids go in the address of the request, which has a length limit. */
export const IDS_AT_ONCE = 100;

/** Null when they could not be saved. */
export async function saveSales(supabase: Client, userId: string, lots: SoldLot[]): Promise<Pick<SalesPlan, 'added' | 'already' | 'noPurchase' | 'review'> & { uncertain?: string[] } | null> {
  try {
    // Every kept row is read and the names picked out here: a name in the request would be in its address.
    const symbols = new Set(lots.map(({ symbol }) => symbol));
    const { rows, complete } = await fetchAllRows<Row>((from, to) =>
      supabase
        .from('sold_lots')
        .select('id, symbol, currency, quantity, bought_on, cost, sold_on, proceeds, trade_number, fingerprint, piece')
        .eq('user_id', userId)
        .is('undone_at', null)
        .order('id')
        .range(from, to));
    if (!complete) return null;
    const { insert, undo, added, already, noPurchase, review } = planBrokerImport(lots, rows.filter(({ symbol }) => symbols.has(symbol)).map(fromRow));
    if (insert.length) {
      // The save and any superseded rows commit together. Reject plans made
      // against an older set of sales, including changes from another tab.
      let result;
      try {
        result = await supabase.rpc('save_imported_sales', {
          p_seen: rows.map(row => row.id),
          p_undo: undo,
          p_rows: insert.map((lot) => toRow(lot, userId)),
        });
      } catch {
        // The write may have committed before the reply was interrupted.
        return { added: 0, already: 0, uncertain: [...symbols] };
      }
      if (result.error || result.data !== insert.length) {
        const code = result.error?.code ?? '';
        // Only a recognised rejection is proof of a failed write. Transport
        // errors can carry codes too, even when the transaction committed.
        if (/^(?:(?:22|23|42)[0-9A-Z]{3}|40001|40P01|57014|PGRST202)$/.test(code)) return null;
        return { added: 0, already: 0, uncertain: [...symbols] };
      }
    }
    return { added, already, ...(review ? { review } : {}), ...(noPurchase ? { noPurchase } : {}) };
  } catch {
    return null;
  }
}
