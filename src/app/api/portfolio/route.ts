import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { readSave, BOOK_SAVE_BYTES } from '@/lib/api/body';
import { definitelyRefused, saveRefused } from '@/lib/api/save-refused';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ensureTickerExists } from '@/lib/supabase/ticker';
import { markConfirmedAddUndone, recordConfirmedAdd } from '@/lib/changes/server';

/**
 * Portfolio write API. Uses the cookie-aware (RLS-enforced) Supabase client and the
 * signed-in user - NOT the service role - so a user can only ever write/delete their
 * own rows. Every insert is stamped with user_id = auth.uid(), which the RLS insert
 * policy (`auth.uid() = user_id`) requires. Falls back to a demo response when Supabase
 * isn't configured.
 */

interface AddPortfolioRequest {
  /** Made by the screen and sent again on another try, so a try whose answer was lost is never saved twice. */
  id?: string;
  symbol: string;
  quantity: number | string;
  /** What was paid per share. Null or empty keeps the holding with no cost saved (shown as "No cost saved", never as a free position). */
  averageBuyPrice: number | string | null;
  brokerageFee?: number | string;
  purchaseDate?: string;
  notes?: string;
  /** 'chat' when an Ask confirm card sent it, so Changes Lyra made can list it (and its undo). */
  source?: string;
}

interface ReplacePortfolioRequest {
  holdings: Array<{
    symbol: string;
    quantity: number | string;
    /** Null, empty or left out keeps the holding with no cost saved, as POST does. 0 is still refused. */
    averageBuyPrice?: number | string | null;
    brokerageFee?: number | string;
    purchaseDate?: string;
    notes?: string;
  }>;
}

interface DeletePortfolioRequest {
  id: string;
  /** 'chat' when an Ask confirm card sent it, so Changes Lyra made can list it (and its undo). */
  source?: string;
}

const demoResponse = () =>
  NextResponse.json(
    {
      ok: false,
      demo: true,
      error: 'Supabase not configured - running in demo mode. Add NEXT_PUBLIC_SUPABASE_URL + anon key to enable persistence.',
    },
    { status: 200 },
  );

const NOT_SAVED = 'Lyra could not save the new holdings, so check your portfolio before you try again.';
/** The answer to a write was lost, so it may have been saved. `unsure` tells the screen to read the holdings again. */
const unsure = (error = 'Lyra could not confirm the save, so check your portfolio before trying again.') =>
  NextResponse.json({ ok: false, unsure: true, error }, { status: 502 });
/** Something failed before any write, or after one. The reader never gets a program's own words. */
function failed(where: string, sent: boolean, error?: string) {
  console.error(JSON.stringify({ at: where, event: 'save_failed', sent }));
  return sent ? unsure(error) : NextResponse.json({ ok: false, error: 'Lyra could not save this, so nothing was changed.' }, { status: 500 });
}

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
/** The holding a lost answer was about, read back by the id it was sent with. Null when it is not there or cannot be read. */
async function readBack(supabase: Client, userId: string, id: string) {
  try {
    const { data, error } = await supabase.from('portfolio_positions').select().eq('id', id).eq('user_id', userId).maybeSingle();
    return error ? null : data;
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const unauthenticated = () =>
  NextResponse.json({ ok: false, error: 'Sign in to save your portfolio.' }, { status: 401 });

export async function POST(request: NextRequest) {
  let sent = false;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return demoResponse();

    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return unauthenticated();

    const body = (await request.json()) as AddPortfolioRequest;

    if (!body.symbol || body.quantity === undefined || body.averageBuyPrice === undefined) {
      return NextResponse.json(
        { ok: false, error: 'Missing required fields: symbol, quantity, averageBuyPrice' },
        { status: 400 },
      );
    }

    const quantity = parseFloat(String(body.quantity));
    // No cost saved: an empty or null price. A typed price still has to be a real number above zero;
    // 0 is not "no cost", it is a free position, so it is still refused.
    const noCost = body.averageBuyPrice === null || String(body.averageBuyPrice).trim() === '';
    const averageBuyPrice = noCost ? null : parseFloat(String(body.averageBuyPrice));
    const brokerageFee = body.brokerageFee ? parseFloat(String(body.brokerageFee)) : 0;

    if (isNaN(quantity) || (averageBuyPrice !== null && isNaN(averageBuyPrice))) {
      return NextResponse.json({ ok: false, error: 'quantity and averageBuyPrice must be valid numbers' }, { status: 400 });
    }
    if (quantity <= 0) {
      return NextResponse.json({ ok: false, error: 'quantity must be greater than 0' }, { status: 400 });
    }
    if (averageBuyPrice !== null && averageBuyPrice <= 0) {
      return NextResponse.json({ ok: false, error: 'averageBuyPrice must be greater than 0' }, { status: 400 });
    }

    const typed = String(body.symbol).toUpperCase().trim();
    if (!typed) {
      return NextResponse.json({ ok: false, error: 'symbol cannot be empty' }, { status: 400 });
    }

    // Ensure ticker exists in the system universe (auto-registers if valid, returns error if not)
    const tickerResult = await ensureTickerExists(typed);
    if (!tickerResult.ok) {
      return NextResponse.json({ ok: false, error: tickerResult.error || 'Failed to register stock ticker.' }, { status: 400 });
    }
    const symbol = tickerResult.symbol;

    // Named here and not by the database, so this very holding can be looked for if its answer is lost.
    const again = typeof body.id === 'string' && UUID.test(body.id) ? body.id.toLowerCase() : null;
    const id = again ?? randomUUID();
    sent = true;
    const { data: answered, error } = await supabase
      .from('portfolio_positions')
      .insert([
        {
          id,
          user_id: user.id,
          symbol,
          quantity,
          average_buy_price: averageBuyPrice,
          brokerage_fee: brokerageFee,
          purchase_date: body.purchaseDate || null,
          ...(symbol.endsWith('.AX') ? { currency: 'AUD' } : {}),
          notes: body.notes || null,
          is_active: true,
        },
      ])
      .select()
      .single()
      .then((answer) => answer, () => ({ data: null, error: { code: '', message: '' } }));

    let data = answered;
    if (error ? !definitelyRefused(error) && !/unique|foreign key/.test(error.message ?? '') : !data) {
      // Never sent a second time: it is looked for, and only a holding that is there is called saved.
      data = await readBack(supabase, user.id, id);
      if (!data) return failed('portfolio.add', true, `Lyra could not confirm ${symbol} was saved, so check your portfolio before you try again.`);
    } else if (error) {
      // The same try sent again: the first one was saved, though its answer never came.
      const first = again && error.code === '23505' ? await readBack(supabase, user.id, again) : null;
      const same = first?.is_active && first.symbol === symbol && Number(first.quantity) === quantity
        && (first.average_buy_price === null ? null : Number(first.average_buy_price)) === averageBuyPrice
        && Number(first.brokerage_fee ?? 0) === brokerageFee && (first.purchase_date ?? null) === (body.purchaseDate || null);
      if (same) {
        return NextResponse.json({ ok: true, data: first });
      }
      let friendlyError = saveRefused(error, 'portfolio.add', 'Lyra could not save this holding, so check your portfolio before you try again.');
      if (first?.is_active) {
        friendlyError = `Lyra already saved ${symbol} from your earlier try, so change it in your portfolio.`;
      } else if (error.message?.includes('unique') || error.code === '23505') {
        friendlyError = `This holding was not saved, because Lyra already has ${symbol} saved at this price on this day, perhaps one you removed.`;
      } else if (error.message?.includes('foreign key') || error.code === '23503') {
        friendlyError = `Lyra could not add ${symbol} to its list of stocks, so this holding was not saved.`;
      }
      return NextResponse.json({ ok: false, error: friendlyError }, { status: 400 });
    }

    if (body.source === 'chat' && data?.id) {
      await recordConfirmedAdd(supabase, user.id, { kind: 'add_portfolio', symbol, targetId: data.id, quantity, price: averageBuyPrice });
    }
    return NextResponse.json({ ok: true, data });
  } catch {
    return failed('portfolio.add', sent);
  }
}

/**
 * GET /api/portfolio - the tickers the signed-in person holds now (one entry per ticker, however many
 * lots). Setup reads it to say beside a typed ticker that it is already held and will be left alone.
 */
export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return demoResponse();

    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return unauthenticated();

    const { data, error } = await supabase.from('portfolio_positions').select('symbol').eq('user_id', user.id).eq('is_active', true);
    if (error) return NextResponse.json({ ok: false, error: 'Could not read your portfolio.' }, { status: 500 });
    const held = Array.from(new Set((data ?? []).map((row) => String((row as { symbol: unknown }).symbol))));
    return NextResponse.json({ ok: true, held });
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not read your portfolio.' }, { status: 500 });
  }
}

/**
 * PUT /api/portfolio - add a list of holdings to the user's book. Used by setup.
 *
 * It only adds. A listed ticker the book already holds is left exactly as it is, every lot of it,
 * and is named back in `alreadyHeld`; a holding is changed in Portfolio, never from setup. Every
 * holding that is not in the list stays as it was, and an empty list changes nothing.
 * (Until v0.182.76 this replaced the whole book: running setup again with one holding typed switched
 * every other holding off, board row 494. It then replaced the listed ticker's rows, which still
 * lost the cost basis of a second lot of that ticker.)
 *   1. Resolve every symbol and build the new rows; if none can be saved, change nothing.
 *   2. One call to add_holdings_if_absent (migration 098): under a per-account lock it reads which
 *      listed tickers are already held (an ACTIVE row) and inserts only the others, so two runs at
 *      once cannot both add a ticker. A missing or uncertain response must never start a second write.
 * Holdings with quantity <= 0, or a typed price that is not above 0, are skipped (not rejected) so
 * that a partial save never silently drops the whole batch. No price at all saves the holding with no cost.
 */
export async function PUT(request: NextRequest) {
  let sentRows = false;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return demoResponse();

    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return unauthenticated();

    const sent = await readSave<ReplacePortfolioRequest>(request, BOOK_SAVE_BYTES);
    if (sent.refusal) return sent.refusal;
    const body = sent.body;

    if (!Array.isArray(body.holdings)) {
      return NextResponse.json({ ok: false, error: 'Missing required field: holdings (array)' }, { status: 400 });
    }

    // Step 0: resolve tickers and build the new rows BEFORE touching the existing book.
    const distinctSymbols = Array.from(
      new Set(
        body.holdings
          .map((h) => String(h.symbol ?? '').toUpperCase().trim())
          .filter(Boolean)
      )
    );

    const resolvedSymbols = new Map<string, string>();
    const skipped: string[] = [];

    for (const sym of distinctSymbols) {
      const res = await ensureTickerExists(sym);
      if (res.ok) {
        resolvedSymbols.set(sym, res.symbol);
      } else {
        skipped.push(sym);
      }
    }

    const rows = body.holdings
      .map((h) => {
        const typed = String(h.symbol ?? '').toUpperCase().trim();
        const symbol = resolvedSymbols.get(typed);
        const quantity = parseFloat(String(h.quantity ?? 0));
        // No cost saved: a price that is null, empty or left out. The row is kept with no cost (shown
        // as "No cost saved"), the same rule as POST. A typed price must still be a number above zero:
        // 0 is a free position and a word is a typo, so those rows are skipped and named.
        const noCost = h.averageBuyPrice === undefined || h.averageBuyPrice === null || String(h.averageBuyPrice).trim() === '';
        const averageBuyPrice = noCost ? null : parseFloat(String(h.averageBuyPrice));
        if (!symbol || !(quantity > 0) || (averageBuyPrice !== null && !(averageBuyPrice > 0))) {
          if (typed && !skipped.includes(typed)) skipped.push(typed);
          return null;
        }
        const brokerageFee = h.brokerageFee !== undefined ? parseFloat(String(h.brokerageFee)) : 0;
        return {
          typed,
          row: {
            user_id: user.id,
            symbol,
            quantity,
            average_buy_price: averageBuyPrice,
            brokerage_fee: Number.isFinite(brokerageFee) && brokerageFee > 0 ? brokerageFee : 0,
            purchase_date: h.purchaseDate || null,
            notes: h.notes || null,
            is_active: true,
          },
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (rows.length === 0 && body.holdings.length > 0) {
      return NextResponse.json(
        { ok: false, skipped, error: `None of these holdings could be saved (${skipped.join(', ')}). Your portfolio was not changed.` },
        { status: 400 },
      );
    }

    // Nothing to save: the book stays as it is.
    if (rows.length === 0) {
      return NextResponse.json({ ok: true, inserted: 0, skipped, added: [], alreadyHeld: [] });
    }

    // Named as they were typed, so the caller can match them to what it sent.
    const typedFor = (symbols: Iterable<string>) => {
      const wanted = new Set(symbols);
      return Array.from(new Set(rows.filter(({ row }) => wanted.has(row.symbol)).map(({ typed }) => typed)));
    };

    // Step 1 (migration 098): the check and the insert in ONE database call, under a per-account
    // lock, so two setup runs at the same moment cannot both add the same ticker. The function runs
    // as the signed-in user (row-level security applies) and only ever for auth.uid().
    sentRows = true;
    const { data: result, error: rpcError } = await supabase.rpc('add_holdings_if_absent', {
      p_holdings: rows.map(({ row }) => ({
        symbol: row.symbol,
        quantity: row.quantity,
        average_buy_price: row.average_buy_price,
        brokerage_fee: row.brokerage_fee,
        purchase_date: row.purchase_date,
        notes: row.notes,
      })),
    });
    if (rpcError) {
      if (rpcError.code === 'PGRST202' || rpcError.code === '42883') {
        return NextResponse.json(
          { ok: false, error: 'Nothing was added because saving holdings is temporarily unavailable, so try again later.' },
          { status: 503 },
        );
      }
      if (!definitelyRefused(rpcError)) return failed('portfolio.put', true);
      return NextResponse.json({ ok: false, error: saveRefused(rpcError, 'portfolio.put', NOT_SAVED) }, { status: 400 });
    }
    const answer = (result ?? {}) as { added?: unknown; already_held?: unknown; inserted?: unknown };
    const names = (values: unknown): string[] =>
      Array.isArray(values) && values.every((s) => typeof s === 'string') ? values : [];
    const added = names(answer.added);
    const already = names(answer.already_held);
    const sentSymbols = new Set(rows.map(({ row }) => row.symbol));
    const returned = [...added, ...already];
    if (!Array.isArray(answer.added) || !Array.isArray(answer.already_held)
      || answer.added.length !== added.length || answer.already_held.length !== already.length
      || returned.length !== sentSymbols.size || new Set(returned).size !== sentSymbols.size
      || returned.some((symbol) => !sentSymbols.has(symbol))
      || answer.inserted !== rows.filter(({ row }) => added.includes(row.symbol)).length) {
      return unsure();
    }
    return NextResponse.json({ ok: true, inserted: answer.inserted, skipped, added: typedFor(added), alreadyHeld: typedFor(already) });
  } catch {
    return failed('portfolio.put', sentRows);
  }
}

export async function DELETE(request: NextRequest) {
  let sent = false;
  const NOT_SURE = 'Lyra could not confirm this holding was removed, so check your portfolio.';
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return demoResponse();

    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return unauthenticated();

    const body = (await request.json()) as DeletePortfolioRequest;
    if (!body.id) {
      return NextResponse.json({ ok: false, error: 'Missing required field: id' }, { status: 400 });
    }

    // RLS limits this to the user's own rows; the explicit user_id filter is belt-and-braces.
    sent = true;
    const { error } = await supabase
      .from('portfolio_positions')
      .update({ is_active: false })
      .eq('id', body.id)
      .eq('user_id', user.id);

    if (error && !definitelyRefused(error)) return failed('portfolio.remove', true, NOT_SURE);
    if (error) {
      return NextResponse.json({ ok: false, error: saveRefused(error, 'portfolio.remove', 'Lyra could not remove this holding, try again.') }, { status: 400 });
    }

    if (body.source === 'chat') await markConfirmedAddUndone(supabase, user.id, 'add_portfolio', body.id);
    return NextResponse.json({ ok: true });
  } catch {
    return failed('portfolio.remove', sent, NOT_SURE);
  }
}
