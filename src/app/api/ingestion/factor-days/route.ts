import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { readScannerHealth } from '@/app/api/health/scanner';
import { isQuiet, saveFactorDay } from '@/lib/research/factor-day';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function secretMatches(supplied: string | null): boolean {
  const configured = Buffer.from(process.env.NOTIFICATION_DISPATCH_SECRET ?? '');
  const given = Buffer.from(supplied ?? '');
  return configured.length > 0 && configured.length === given.length && timingSafeEqual(configured, given);
}

/**
 * The daily save of the factor snapshot, called by .github/workflows/factor-days.yml after the US close with the
 * secret the app and its jobs already share. OFF unless FACTOR_DAYS_ENABLED is exactly 1: off, it answers `off` and
 * reads nothing. The answer is counts and labels only: the job's log is public.
 *
 * 503 when a day that should have been saved was not, and no earlier run kept it, so the job goes red and says why. Nothing is saved from a scan
 * that failed or covered only some names (src/lib/research/factor-day.ts). `?last=1` marks the day's last try, when a
 * store that did not answer no longer holds the day back.
 */
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('x-notification-secret'))) return NextResponse.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const lastTry = new URL(request.url).searchParams.get('last') === '1';
  const db = createSupabaseAdminClient() as unknown as SupabaseLike | null;
  const answer = await saveFactorDay({ now: new Date(), db, scan: readScannerHealth, lastTry });
  const ok = isQuiet(answer);
  return NextResponse.json({ ok, ...answer }, { status: ok ? 200 : 503 });
}
