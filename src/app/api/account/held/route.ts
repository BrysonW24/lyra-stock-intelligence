import { NextResponse } from 'next/server';
import { bookFxRates, getDashboardData } from '@/lib/data';
import { heldBook } from '@/lib/held-and-cash';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/**
 * What the signed-in reader holds, for the two pictures in Your money (setup): each name's worth and the largest one's
 * share, read as Home and Portfolio read them. `book` is null with no holdings, or when one of them has no price.
 * Someone with no account keeps their holdings on their device, so they are sent the day's exchange rate alone.
 */
export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const user = supabase ? (await supabase.auth.getUser()).data.user : null;
    if (!user) return reply({ ok: true, book: null, fx: await bookFxRates() });
    const data = await getDashboardData();
    if (data.unavailable) return reply({ ok: false }, 500);
    const fx = data.fx ?? null;
    return reply({ ok: true, book: heldBook(data.portfolio, fx), fx });
  } catch {
    return reply({ ok: false }, 500);
  }
}
