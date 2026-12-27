import { type NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { readTickerList } from '@/lib/api/ticker-list';
import { readEvidence } from '@/lib/holding-evidence-read';
import { rateLimitShared } from '@/lib/ratelimit';
import { isRetired } from '@/lib/retired-symbols';

/**
 * What Lyra holds on one company, for and against it: `POST { symbols: ["NVDA"] }`. Public records only. The ticker
 * travels in the body, not the address, and nothing else is read from the request: not the reader's confidence, their
 * reason, or that they hold it. The reason is matched to these facts in the reader's own browser. Not stored.
 */
export const dynamic = 'force-dynamic';
/** A company's first read is a few megabytes from the SEC, then its yearly accounts. */
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const rl = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'holding-evidence', capacity: 10, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ ok: false, error: 'Too many lookups - wait a moment.' }, { status: 429 });

  const { tooLarge, symbols } = await readTickerList(request);
  const symbol = symbols[0];
  if (tooLarge || symbols.length !== 1 || !symbol) return NextResponse.json({ ok: false, error: 'Ask about one company.' }, { status: tooLarge ? 413 : 400 });
  // A retired ticker may be another company by now, so nothing is looked up on it.
  if (await isRetired(symbol)) return NextResponse.json({ ok: false, error: 'Lyra no longer covers that name.' }, { status: 404 });

  const read = await readEvidence(symbol).catch(() => null);
  if (!read) return NextResponse.json({ ok: false }, { status: 503 });
  return NextResponse.json({ ok: true, ...read }, { headers: { 'cache-control': 'private, no-store' } });
}
