import { after, NextResponse } from 'next/server';
import { readPracticeAccount } from '@/lib/trading/practice-orders';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Paper account analytics - the "where do I view + analyse it" surface for the paper bot.
 * Persisted + durable (per-user, RLS) for a signed-in user; in-memory session summary in demo mode.
 * An account that could not be read is a 503, so the page says so and asks again.
 * Returns open positions marked to the latest scan price, with simulated unrealised P/L.
 * Waiting orders are brought up to date first, which can save a pretend buy: opening the account is when Lyra looks.
 */
export async function GET() {
  const summary = await readPracticeAccount((work) => {
    try {
      after(() => work);
    } catch {
      // Outside a request nothing can be kept going, and the next visit does it.
    }
  });
  return summary ? NextResponse.json(summary) : NextResponse.json({ ok: false }, { status: 503 });
}
