import { NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { publishedEditions } from '@/lib/briefing-live';
import { PUBLIC_EDITIONS, toPublicEdition } from '@/lib/briefing-public';
import { env } from '@/lib/env';
import { rateLimitShared } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/updates/briefing/public - the free evening briefing's newest published editions, which Solo reads when the
 * shared store is away (briefing-public.ts). Public market news, the same for every caller: no session is read, and the
 * paid briefing's rows are not in it.
 *
 * Rate limited per IP and cacheable for five minutes. With nothing found and a source silent it is a 503, never "none
 * published". A deploy with no database (Solo, a local copy) serves nothing (404), so Solo never asks itself.
 */
export async function GET(request: NextRequest) {
  const limited = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'updates_briefing_public', capacity: 30, windowMs: 60_000 });
  if (!limited.allowed) {
    return NextResponse.json({ ok: false, reason: 'rate_limited' }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limited.retryAfterSec) } });
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return NextResponse.json({ ok: false, reason: 'not_served' }, { status: 404, headers: NO_STORE });
  const { editions, silent } = await publishedEditions(PUBLIC_EDITIONS);
  if (silent && editions.length === 0) return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 503, headers: NO_STORE });
  return NextResponse.json(
    { ok: true, silent, editions: editions.map(toPublicEdition) },
    { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } },
  );
}
