import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardAiRoute } from '@/lib/api/ai-guard';
import { alertOwner, SIGN_IN_UNREAD } from '@/lib/trading/paper-account-repo';
import { PAPER_BOT_MAX_SHARES } from '@/lib/trading/paper-bot-link';
import { cancelPracticeOrder, offerPracticeLimit, placePracticeLimit, viewPracticeOrder } from '@/lib/trading/practice-orders';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const symbol = z.string().trim().min(1).max(12);
const id = z.string().uuid();
const Asked = z.discriminatedUnion('action', [
  z.object({ action: z.literal('offer'), symbol }).strict(),
  z.object({ action: z.literal('place'), id, symbol, shares: z.number().int().min(1).max(PAPER_BOT_MAX_SHARES), limit: z.number().positive().finite() }).strict(),
  z.object({ action: z.literal('view'), id }).strict(),
  z.object({ action: z.literal('cancel'), id }).strict(),
]);

const no = (reason: string, status: number, more: object = {}, headers?: HeadersInit) => NextResponse.json({ ok: false, reason, ...more }, { status, headers });
const NOT_READ = 'Enter a company, a whole number of shares and a price.';

/**
 * Limit buys that wait in the practice account: `offer` is what the ticket works from, `place` puts one in, `view` is
 * one order's own screen and `cancel` ends it (src/lib/trading/practice-orders.ts). Pretend money only: no model is
 * asked and no real order can be placed. The guard is the shared one, for its size and rate limits.
 */
export async function POST(request: NextRequest) {
  let placing = false;
  try {
    const guard = await guardAiRoute<unknown>(request, { scope: 'practice-orders' });
    // The guard's refusals are codes for a machine, and the ticket shows a reason as it stands.
    if (!guard.ok) {
      const { status, headers } = guard.response;
      return status === 429 ? no('Too many tries in a minute, so wait a moment and try again.', status, {}, { 'Retry-After': headers.get('Retry-After') ?? '60' }) : no(NOT_READ, status);
    }
    const asked = Asked.safeParse(guard.body);
    if (!asked.success) return no(NOT_READ, 400);
    placing = asked.data.action === 'place';

    const reader = await alertOwner(guard);
    if (reader === 'unread') return no(SIGN_IN_UNREAD, 503);
    if (reader.owner === null) return no('Sign in to keep a pretend order.', 401, { signIn: true });

    const { data } = asked;
    if (data.action === 'offer') return NextResponse.json(await offerPracticeLimit(data.symbol));
    if (data.action === 'place') return NextResponse.json(await placePracticeLimit(data));
    const read = await (data.action === 'view' ? viewPracticeOrder(data.id) : cancelPracticeOrder(data.id));
    return NextResponse.json(read, { status: read.ok ? 200 : read.gone ? 404 : 503 });
  } catch {
    // The same order sent again is found by its id, so pressing again is always safe.
    return no(placing ? 'Lyra could not finish that, so press it again: the order is never placed twice.' : 'Lyra could not finish that, so try again.', 500);
  }
}
