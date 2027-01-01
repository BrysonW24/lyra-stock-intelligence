import { NextResponse } from 'next/server';
import { changeOf, type HeldLot, type HoldingChange } from '@/lib/holding-history';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const answer = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/** 10,000 changes, far past what one person saves. More than that is answered as not read, never cut short. */
const MAX_PAGES = 10;

/**
 * Every purchase the signed-in reader saved and each change to one, from the record the database keeps
 * (`holding_changes`), with the purchases held now. It takes nothing from the caller and saves nothing, and it reaches
 * that reader's own rows alone. All of it or none: half a history would say a change never happened. What went wrong is
 * answered with a word, because the database's own message can quote a row.
 */
export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return answer({ ok: false, demo: true });
    const { data } = await supabase.auth.getUser();
    const userId = data.user?.id;
    if (!userId) return answer({ ok: false }, 401);

    // Held first: a purchase saved between the two reads then has its row, and is not taken for an old one without.
    const lots = await fetchAllRows<{ id: string; symbol: string; quantity: number | null }>(
      (from, to) => supabase.from('portfolio_positions').select('id, symbol, quantity').eq('user_id', userId).eq('is_active', true).order('id').range(from, to),
      { maxPages: MAX_PAGES },
    );
    const kept = await fetchAllRows<Record<string, unknown>>(
      (from, to) => supabase.from('holding_changes').select('id, position_id, what, before, after, changed_at').eq('user_id', userId).order('id').range(from, to),
      { maxPages: MAX_PAGES },
    );
    const changes = kept.rows.map(changeOf);
    if (!lots.complete || !kept.complete || changes.includes(null)) return answer({ ok: false }, 503);
    const held: HeldLot[] = lots.rows.map(({ id, symbol, quantity }) => ({ lot: id, symbol, shares: quantity === null ? null : Number(quantity) }));
    return answer({ ok: true, changes: changes as HoldingChange[], held });
  } catch {
    return answer({ ok: false }, 500);
  }
}
