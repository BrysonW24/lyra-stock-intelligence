import { NextResponse, type NextRequest } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { readAbout } from '@/lib/emerging-winner/about';
import { rateLimitShared } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

/** A ticker as the scan and the research write one: NVDA, BRK-B, BHP.AX, 5801.T. */
const TICKER = /^[A-Z0-9][A-Z0-9.-]{0,14}$/;

/**
 * What one company of Today's scan does, in words Lyra already stores, with their source: `?name=NVDA`. `about` is null where none are
 * stored, and 'unread' where they could not be read. Public words about a company: nothing of the reader is used.
 */
export async function GET(request: NextRequest) {
  const limited = await rateLimitShared(clientIp(request), { scope: 'company-about', capacity: 60, windowMs: 60_000 });
  if (!limited.allowed) return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  const name = request.nextUrl.searchParams.get('name')?.toUpperCase() ?? '';
  if (!TICKER.test(name)) return NextResponse.json({ error: 'Not a ticker.' }, { status: 400 });
  return NextResponse.json({ about: await readAbout(name, 'scan') }, { headers: { 'cache-control': 'private, no-store' } });
}
