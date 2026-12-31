import { type NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { readTickerList } from '@/lib/api/ticker-list';
import { buildScoreHistory } from '@/lib/live-signals';
import { rateLimitShared } from '@/lib/ratelimit';

/** Three months of closes: the longest view of the line a signal change opens with on Latest news. */
const DAYS = 92;

/**
 * One name's score at each finished close, oldest first: `POST { symbols: ["NVDA"] }`. Worked out from the same daily
 * prices the name is scored from now, and stored nowhere. The ticker travels in the body, not the address, and nothing
 * else is read from the request. No days for a name with no prices to read, or one that has stopped trading.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const rl = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'score-history', capacity: 20, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many lookups - wait a moment.' }, { status: 429 });

  const { tooLarge, symbols } = await readTickerList(request);
  if (tooLarge) return NextResponse.json({ error: 'That is too long to be a ticker.' }, { status: 413 });
  const [symbol] = symbols;
  return NextResponse.json({ days: symbol ? await buildScoreHistory(symbol, DAYS) : [] }, { headers: { 'cache-control': 'private, no-store' } });
}
