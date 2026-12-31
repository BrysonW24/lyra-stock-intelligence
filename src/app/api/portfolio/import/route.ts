import { NextRequest, NextResponse } from 'next/server';
import { readSave, BOOK_SAVE_BYTES } from '@/lib/api/body';
import { definitelyRefused, saveRefused } from '@/lib/api/save-refused';
import { saveSales } from '@/lib/portfolio-import/save-sales';
import { lotKey, MAX_IMPORT_ROWS, rowProblem, type IfHeld, type ImportRow } from '@/lib/portfolio-import/parse';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ensureTickerExists } from '@/lib/supabase/ticker';
import { normaliseSymbol } from '@/lib/symbols';
import { isSoldLot, MAX_SOLD_LOTS, type SoldLot } from '@/lib/true-return/sold-lots';

/**
 * Saves the rows a person confirmed from a broker file. It only ever adds, unless a name already in
 * the book is listed in `replace` (or `ifHeld` is 'replace', for every name sent); nothing is removed
 * for a name that did not save whole. A replaced name keeps the levels and notes its lots had.
 * Reads and writes go through the RLS client, so a person can only touch their own rows.
 *
 * `sales` is what the file shows sold. They are kept apart from the holdings, after them, and whatever becomes of
 * them the holdings stand: `sales.lost` names the shares whose sales were not kept.
 */

/** A transport failure can lose the answer after a committed write. */
const NOT_CONFIRMED = 'Lyra could not confirm this holding was saved, so check your portfolio before you try again.';
const notSaved = (error: { code?: string | null }) =>
  definitelyRefused(error) ? 'Lyra could not save this holding, so it was left as it was.' : NOT_CONFIRMED;

interface StoredLot {
  id: string;
  symbol: string;
  quantity: number | string;
  currency?: string | null;
  brokerage_fee: number | string | null;
  average_buy_price: number | string | null;
  purchase_date: string | null;
  is_active: boolean;
  target_allocation_pct?: number | string | null;
  stop_loss_price?: number | string | null;
  take_profit_price?: number | string | null;
  notes?: string | null;
}

/**
 * What the reader set on a name's lots, for the lots that take their place. A price level goes on
 * every new lot, as it is a price for the share. The target weight and the notes of the lots that leave
 * go on the first alone, so they are not counted twice. Lots that disagree are named: Lyra does not pick.
 */
function levelsOf(active: StoredLot[], leaving: StoredLot[]): { each: Record<string, unknown>; first: Record<string, unknown>; unclear: boolean } {
  const set = (column: 'target_allocation_pct' | 'stop_loss_price' | 'take_profit_price' | 'notes') =>
    [...new Set((/_price$/.test(column) ? active : leaving).flatMap((lot) => lot[column] ?? []))];
  const one = (column: 'target_allocation_pct' | 'stop_loss_price' | 'take_profit_price') => {
    const values = set(column);
    return values.length === 1 ? { [column]: values[0] } : {};
  };
  const notes = set('notes');
  return {
    each: { ...one('stop_loss_price'), ...one('take_profit_price') },
    first: { ...one('target_allocation_pct'), ...(notes.length ? { notes: notes.join('\n') } : {}) },
    unclear: (['target_allocation_pct', 'stop_loss_price', 'take_profit_price'] as const).some((column) => set(column).length > 1),
  };
}

/**
 * Whether a saved holding can be corrected from a file. Until migration 164 nothing named a currency when a holding was
 * saved, so an ASX one was marked with the column's default, US dollars, or with none. There that mark says nothing. Any
 * other currency was put there by someone and still stops the save. replace_imported_holding keeps the same rule.
 */
const currencyFits = (symbol: string, saved: string | null | undefined): boolean =>
  saved === undefined || (symbol.endsWith('.AX') ? ['AUD', 'USD', ''].includes(saved ?? '') : saved === 'USD');

export async function POST(request: NextRequest) {
  /** A write has been sent, so a failure after it no longer means nothing changed. */
  let sentAny = false;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ ok: false, demo: true, error: 'Supabase not configured - running in demo mode.' });
    }
    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return NextResponse.json({ ok: false, error: 'Sign in to save your portfolio.' }, { status: 401 });

    const read = await readSave<{ holdings?: ImportRow[]; ifHeld?: IfHeld; replace?: string[]; sales?: SoldLot[] }>(request, BOOK_SAVE_BYTES);
    if (read.refusal) return read.refusal;
    const body = read.body;
    // A file where every share was sold has sales to save and no holding.
    const onlySales = Array.isArray(body.sales) && body.sales.length > 0;
    if (!Array.isArray(body.holdings) || (body.holdings.length === 0 && !onlySales) || body.holdings.length > MAX_IMPORT_ROWS) {
      return NextResponse.json({ ok: false, error: `Send between 1 and ${MAX_IMPORT_ROWS} holdings.` }, { status: 400 });
    }
    const replace = body.ifHeld === 'replace';
    const replaceNames = new Set((Array.isArray(body.replace) ? body.replace : []).map((name) => normaliseSymbol(String(name))));

    const failed: { symbol: string; reason: string }[] = [];
    const wanted = new Map<string, ImportRow[]>();
    for (const sent of body.holdings) {
      const row: ImportRow = { ...sent, symbol: normaliseSymbol(sent?.symbol ?? ''), brokerageFee: sent?.brokerageFee ?? 0 };
      // A null price keeps a holding that has no cost saved; checked against the book below.
      const problem = rowProblem(replace && row.averageBuyPrice === null ? { ...row, averageBuyPrice: 1 } : row);
      if (problem) failed.push({ symbol: row.symbol, reason: problem });
      else wanted.set(row.symbol, [...(wanted.get(row.symbol) ?? []), row]);
    }
    // A name with one bad row is not saved in part.
    for (const { symbol } of failed) wanted.delete(symbol);

    const { data: stored, error: readError } = await supabase
      .from('portfolio_positions')
      .select('id, symbol, quantity, currency, brokerage_fee, average_buy_price, purchase_date, is_active, target_allocation_pct, stop_loss_price, take_profit_price, notes')
      .eq('user_id', user.id);
    if (readError) return NextResponse.json({ ok: false, error: 'Could not read your portfolio. Nothing was changed.' }, { status: 500 });
    const book = [...((stored ?? []) as StoredLot[])];

    let added = 0;
    const held: string[] = [];
    const checkLevels: string[] = [];
    /** Names that failed and may have changed in the book all the same, so they are worth a look there. */
    const checkHoldings: string[] = [];
    /** Names the market lists under another code, so the code and currency their sales were read with are wrong. */
    const renamed = new Set<string>();
    for (const [typed, rows] of wanted) {
      // One name's look-up failing never stops the names after it, or hides what was saved before it.
      const ticker = await ensureTickerExists(typed).catch(() => ({ ok: false as const, error: 'Lyra could not look up this share, so it was left as it was.' }));
      if (!ticker.ok) {
        failed.push({ symbol: typed, reason: ticker.error });
        continue;
      }
      const symbol = ticker.symbol;
      if (symbol !== typed) renamed.add(typed);
      const lots = book.filter((lot) => lot.symbol === symbol);
      const active = lots.filter((lot) => lot.is_active);
      if (active.some((lot) => !currencyFits(symbol, lot.currency))) {
        failed.push({ symbol, reason: 'Your saved holding is unchanged, so check the currency on your original statement.' });
        continue;
      }
      if (active.length) {
        held.push(symbol);
        if (!replace && !replaceNames.has(typed) && !replaceNames.has(symbol)) continue;
      }
      // Never a way to add a holding without a cost, or to wipe one that is saved.
      if (rows.some((row) => row.averageBuyPrice === null) && (!active.length || active.some((lot) => Number(lot.average_buy_price) > 0))) {
        failed.push({ symbol, reason: 'The buy price must be more than zero.' });
        continue;
      }

      // NULL dates don't conflict in the open-lot index. When the symbol is new,
      // let the existing account lock recheck it and save all its lots together.
      if (!lots.length || (!active.length && rows.some((row) => !row.purchaseDate))) {
        let result;
        sentAny = true;
        try {
          result = await supabase.rpc('add_holdings_if_absent', {
            p_holdings: rows.map((row) => ({
              symbol,
              quantity: row.quantity,
              average_buy_price: row.averageBuyPrice,
              brokerage_fee: row.brokerageFee,
              purchase_date: row.purchaseDate ?? null,
            })),
          });
        } catch {
          // The write may have committed before its acknowledgement was lost.
          failed.push({ symbol, reason: NOT_CONFIRMED });
          checkHoldings.push(symbol);
          continue;
        }
        const { data, error } = result;
        if (!error && Array.isArray(data?.added) && Array.isArray(data?.already_held)) {
          if (data.inserted === rows.length && data.added.length === 1 && data.added[0] === symbol && !data.already_held.length) {
            added += rows.length;
            continue;
          }
          if (data.inserted === 0 && !data.added.length && data.already_held.length === 1 && data.already_held[0] === symbol) {
            held.push(symbol);
            continue;
          }
        }
        const reason = error ? saveRefused(error, 'portfolio.import', notSaved(error)) : NOT_CONFIRMED;
        failed.push({ symbol, reason });
        if (reason === NOT_CONFIRMED) checkHoldings.push(symbol);
        continue;
      }

      // A removed lot can share its day and price with one still held. The held one goes in last, so it is the one found.
      const byKey = new Map([...lots.filter((lot) => !lot.is_active), ...active].map((lot) => [lotKey(symbol, lot.purchase_date, Number(lot.average_buy_price)), lot]));
      const values = (row: ImportRow) => ({
        quantity: row.quantity,
        // No cost: keep what is stored (null, or 0 where the older column takes no null).
        average_buy_price: row.averageBuyPrice ?? active[0]!.average_buy_price,
        brokerage_fee: row.brokerageFee,
        purchase_date: row.purchaseDate ?? null,
        is_active: true,
      });
      // Lots that stay in place keep their own levels, so only the lots that take over from others need them.
      const staying = new Set(rows.map((row) => lotKey(symbol, row.purchaseDate, row.averageBuyPrice)));
      const levels = levelsOf(active, active.filter((lot) => !staying.has(lotKey(symbol, lot.purchase_date, Number(lot.average_buy_price)))));
      let first = true;
      const carried = () => {
        const extra = first ? { ...levels.each, ...levels.first } : levels.each;
        first = false;
        return extra;
      };
      // Match the rows that were read, then replace this name in one transaction.
      let ambiguous = false;
      let newLots = false;
      const changes = rows.map((row) => {
        const key = lotKey(symbol, row.purchaseDate, row.averageBuyPrice);
        const match = byKey.get(key);
        if (match && !match.is_active &&
            lots.filter((lot) => lotKey(symbol, lot.purchase_date, Number(lot.average_buy_price)) === key).length !== 1) {
          ambiguous = true;
        }
        if (!match?.is_active) newLots = true;
        return { id: match?.id ?? null, ...values(row), ...(match?.is_active ? {} : carried()) };
      });
      if (ambiguous) {
        failed.push({ symbol, reason: 'More than one past purchase matches, so check the dates and prices in your portfolio.' });
        continue;
      }
      let result;
      sentAny = true;
      try {
        result = await supabase.rpc('replace_imported_holding', {
          p_symbol: symbol, p_seen: lots, p_rows: changes,
        });
      } catch {
        // A thrown transport failure does not prove the transaction was rolled back.
        failed.push({ symbol, reason: NOT_CONFIRMED });
        checkHoldings.push(symbol);
        continue;
      }
      if (result.error || result.data !== rows.length) {
        const reason = result.error?.code === '40001'
          ? 'Your portfolio changed during this save, so check the latest holdings before importing again.'
          : result.error ? saveRefused(result.error, 'portfolio.import', notSaved(result.error)) : NOT_CONFIRMED;
        failed.push({ symbol, reason });
        if (reason === NOT_CONFIRMED) checkHoldings.push(symbol);
        continue;
      }
      if (newLots && levels.unclear) checkLevels.push(symbol);
      added += rows.length;

    }

    const sent = Array.isArray(body.sales) ? body.sales : [];
    const look = checkHoldings.length ? { checkHoldings } : {};
    if (!sent.length) return NextResponse.json({ ok: failed.length === 0, added, held, failed, checkLevels, ...look });
    // A sale with one bad row is not kept in part, so its whole name is left.
    const bad = new Set(sent.filter((lot) => !isSoldLot(lot) || renamed.has(lot.symbol)).map((lot) => String(lot?.symbol ?? '').slice(0, 12)));
    const good = sent.filter((lot) => isSoldLot(lot) && !bad.has(lot.symbol));
    const kept = sent.length > MAX_SOLD_LOTS ? null : good.length ? await saveSales(supabase, user.id, good) : { added: 0, already: 0 };
    const lost = [...new Set([...bad, ...(kept ? ('uncertain' in kept ? kept.uncertain ?? [] : []) : good.map(({ symbol }) => symbol))])].filter(Boolean);
    return NextResponse.json({ ok: failed.length === 0, added, held, failed, checkLevels, ...look, sales: { added: 0, already: 0, ...kept, lost } });
  } catch {
    console.error(JSON.stringify({ at: 'portfolio.import', event: 'save_failed', sentAny }));
    return NextResponse.json(sentAny
      ? { ok: false, unsure: true, error: 'Lyra could not confirm this file was saved, so check your portfolio before you try again.' }
      : { ok: false, error: 'Lyra could not save this file, so nothing was changed.' }, { status: 500 });
  }
}
