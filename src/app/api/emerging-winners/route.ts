import { type NextRequest, NextResponse } from 'next/server';
import { rateLimitShared } from '@/lib/ratelimit';
import { clientIp } from '@/lib/api/ai-guard';
import { loadEmergingWinnerName, loadEmergingWinnerQueue } from '@/lib/emerging-winner/load';

/**
 * Public, read-only Emerging Winner Engine research queue (shadow-live). Returns the newest finished
 * run's ranked, risk-gated predictions from the immutable ledger (migration 056); with no finished run
 * to show, an empty queue and the reason (`empty`), never the illustrative names; the demo queue only
 * when Supabase is not configured. The deterministic engine owns every number; this route only reads.
 * `?name=ASTS` answers with that one company of the run in the queue, or none when the run does not hold it.
 * Research only - the payload never contains a buy/sell instruction or a price target.
 */
export const dynamic = 'force-dynamic';

const TICKER = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;

export async function GET(request: NextRequest) {
  const limited = await rateLimitShared(clientIp(request), {
    scope: 'emerging-winners',
    capacity: 30,
    windowMs: 60_000,
  });
  if (!limited.allowed) {
    return NextResponse.json({ ok: false, error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const name = request.nextUrl.searchParams.get('name')?.toUpperCase();
  if (name !== undefined && !TICKER.test(name)) return NextResponse.json({ ok: false, error: 'Not a ticker.' }, { status: 400 });

  const queue = name === undefined ? await loadEmergingWinnerQueue() : await loadEmergingWinnerName(name);
  return NextResponse.json({ ok: !queue.unavailable, ...queue }, { status: queue.unavailable ? 503 : 200 });
}
