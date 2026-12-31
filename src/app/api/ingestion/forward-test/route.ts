import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { needsNobody, runForwardTest } from '@/lib/research/forward-test-run';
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
 * The monthly forward test of the ranking, called by .github/workflows/forward-test.yml with the secret the app and its
 * jobs already share. It reads and never writes. The answer is counts and labels only: the job's log is public.
 *
 * 503 when it could not be run, or when a horizon reads behind, so the job goes red and the owner is told.
 */
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('x-notification-secret'))) return NextResponse.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  const answer = await runForwardTest({ db: createSupabaseAdminClient() as unknown as SupabaseLike | null });
  const ok = needsNobody(answer);
  return NextResponse.json({ ok, ...answer }, { status: ok ? 200 : 503 });
}
