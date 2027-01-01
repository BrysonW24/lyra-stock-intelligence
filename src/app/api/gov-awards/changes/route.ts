import { type NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { awardIdOf } from '@/lib/award-money';
import { readAwardChanges } from '@/lib/ingestion/award-record';
import { rateLimitShared } from '@/lib/ratelimit';

/**
 * Each change to one opened contract: `GET ?record=<its USAspending link>`. A public record, and nothing about the reader
 * is read or kept. Only a contract's own id is taken from the link, so no other address is asked.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const rl = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'award-changes', capacity: 20, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many lookups - wait a moment.' }, { status: 429 });
  const id = awardIdOf(request.nextUrl.searchParams.get('record') ?? '');
  if (!id) return NextResponse.json({ error: 'That is not a contract on USAspending.' }, { status: 400 });
  const changes = await readAwardChanges(id);
  return NextResponse.json({ changes }, { status: changes ? 200 : 502, headers: { 'cache-control': 'private, no-store' } });
}
