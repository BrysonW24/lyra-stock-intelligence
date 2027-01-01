import { NextResponse } from 'next/server';
import { readAccountLine } from '@/lib/trading/account-line-read';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * The practice account over time, and each held share since it was bought: the signed-in reader's own saved trades set
 * against public daily closes. Asked for once as the page opens and again after a trade, never on the 15 second read of
 * the account. A read that failed is a 503, so the page says so and offers another try.
 */
export async function GET() {
  const read = await readAccountLine();
  return read
    ? NextResponse.json(read, { headers: { 'Cache-Control': 'private, no-store' } })
    : NextResponse.json({ ok: false }, { status: 503 });
}
