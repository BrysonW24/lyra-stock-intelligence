import { type NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { readTickerList } from '@/lib/api/ticker-list';
import { rateLimitShared } from '@/lib/ratelimit';
import { readEvidence } from '@/lib/research-evidence';
import { isRetired } from '@/lib/retired-symbols';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Filings, headlines and other public evidence by ticker, for saved research questions: `POST { symbols: ["AMD"] }`.
 * Symbols travel in the body and nothing else is read from the request: no question, note, account or price. The
 * request is not stored. `stored` is false on a copy with no database, where there is nothing to look in. A ticker
 * whose look failed altogether is null, and a retired one is not looked for: its letters may now be another company.
 */
export const dynamic = 'force-dynamic';

/** Each company is a few small reads. A page with more to look at asks again for the rest (use-research-questions.ts). */
const MOST = 12;

export async function POST(request: NextRequest) {
  const rl = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'research-evidence', capacity: 20, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many lookups - wait a moment.' }, { status: 429 });

  const { tooLarge, symbols } = await readTickerList(request);
  if (tooLarge) return NextResponse.json({ error: 'That is too many names to look up at once.' }, { status: 413 });

  const headers = { 'cache-control': 'private, no-store' };
  if (!(await createSupabaseServerClient().catch(() => null))) return NextResponse.json({ stored: false, evidence: {} }, { headers });

  const asked = symbols.slice(0, MOST);
  const retired = await Promise.all(asked.map(isRetired));
  const reads = await Promise.all(asked.map((symbol, index) => (retired[index] ? { items: [], read: [], failed: [] } : readEvidence(symbol).catch(() => null))));
  return NextResponse.json({ stored: true, evidence: Object.fromEntries(asked.map((symbol, index) => [symbol, reads[index]])) }, { headers });
}
