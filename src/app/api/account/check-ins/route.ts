import { NextRequest, NextResponse } from 'next/server';
import { readJsonCapped } from '@/lib/api/body';
import { CheckInInput, checkInsFrom, REASON_MAX } from '@/lib/check-ins';
import { localDayIso } from '@/lib/local-day';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * How confident the signed-in reader said they were in what they hold (holding_check_ins, migration 161). GET gives all
 * of theirs, newest first: which holding is asked about never goes in an address. PUT saves today's answer for one
 * holding, or changes it. The server sets the day, so nobody can fill in a past one once the price is known. Every call
 * runs under the reader's own session, so row access holds them to their own rows. `unavailable` means there is nowhere
 * to keep them yet, and never "none".
 */
const unavailable = () => NextResponse.json({ ok: false, unavailable: true });
const signIn = () => NextResponse.json({ ok: false, error: 'Sign in to keep a check-in.' }, { status: 401 });
const failed = () => NextResponse.json({ ok: false }, { status: 500 });
/** Postgres and PostgREST's ways of saying the table is not there. */
const notApplied = (code: string | undefined) => code === '42P01' || code === 'PGRST205';
/** One request's worth, and years of answers for most people. The newest are the ones given. */
const MOST = 1_000;
/** A ticker, a number and one line in any alphabet, with room to spare. */
const ONE_CHECK_IN_BYTES = 4 * 1024;

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

async function open(): Promise<{ supabase: Client; userId: string } | NextResponse> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return unavailable();
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return { supabase, userId: data.user.id };
  // A sign-in that could not be checked is a failure, never "signed out".
  return error?.name === 'AuthRetryableFetchError' ? failed() : signIn();
}

export async function GET() {
  try {
    const session = await open();
    if (session instanceof NextResponse) return session;
    const { data, error } = await session.supabase
      .from('holding_check_ins')
      .select('symbol, day, level, reason')
      .eq('user_id', session.userId)
      .order('day', { ascending: false })
      .limit(MOST);
    if (error) return notApplied(error.code) ? unavailable() : failed();
    return NextResponse.json({ ok: true, checkIns: checkInsFrom(data) });
  } catch {
    return failed();
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await open();
    if (session instanceof NextResponse) return session;
    const sent = CheckInInput.safeParse((await readJsonCapped<unknown>(request, ONE_CHECK_IN_BYTES)).body);
    if (!sent.success) {
      return NextResponse.json({ ok: false, error: `Pick a number from 1 to 5, and keep the reason under ${REASON_MAX} letters.` }, { status: 400 });
    }
    const now = new Date();
    const checkIn = { ...sent.data, day: localDayIso(now) };
    const { error } = await session.supabase
      .from('holding_check_ins')
      .upsert({ user_id: session.userId, ...checkIn, updated_at: now.toISOString() }, { onConflict: 'user_id,symbol,day' });
    if (error) return notApplied(error.code) ? unavailable() : failed();
    return NextResponse.json({ ok: true, checkIn });
  } catch {
    return failed();
  }
}
