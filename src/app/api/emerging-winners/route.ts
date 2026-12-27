import { type NextRequest, NextResponse } from 'next/server';
import { rateLimitShared } from '@/lib/ratelimit';
import { clientIp } from '@/lib/api/ai-guard';
import { readAbout } from '@/lib/emerging-winner/about';
import { withFiled } from '@/lib/emerging-winner/filed';
import { loadEmergingWinnerName, loadEmergingWinnerQueue } from '@/lib/emerging-winner/load';

/**
 * Public, read-only Emerging Winner Engine research queue (shadow-live). Returns the newest finished
 * run's ranked, risk-gated predictions from the immutable ledger (migration 056); with no finished run
 * to show, an empty queue and the reason (`empty`), never the illustrative names; the demo queue only
 * when Supabase is not configured. The deterministic engine owns every number; this route only reads.
 * `?name=ASTS` answers with that one company of the run in the queue, or none when the run does not hold it, and with
 * what the company does in stored words, else its industry on file with the SEC (`about`).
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

  const [queue, stored] = await Promise.all([
    name === undefined ? loadEmergingWinnerQueue() : loadEmergingWinnerName(name),
    name === undefined ? undefined : readAbout(name),
  ]);
  const about = stored === undefined ? undefined : withFiled(stored, queue.queue[0]?.company, queue.generated_at);
  return NextResponse.json({ ok: !queue.unavailable, ...queue, about }, { status: queue.unavailable ? 503 : 200 });
}
