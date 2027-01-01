import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardAiRoute } from '@/lib/api/ai-guard';
import { alertOwner, SIGN_IN_UNREAD } from '@/lib/trading/paper-account-repo';
import { PAPER_BOT_MAX_SHARES } from '@/lib/trading/paper-bot-link';
import { LimitReasonInput } from '@/lib/trading/paper-reasons';
import { cancelPracticeOrder, offerPracticeLimit, placePracticeLimit, viewPracticeOrder } from '@/lib/trading/practice-orders';
import { offerPracticeSale, placePracticeSale, sellPracticeNow } from '@/lib/trading/practice-sales';
import { buyBackShort, offerPracticeShort, offerStartAgain, openPracticeShort, startAgain, viewPracticeShort } from '@/lib/trading/practice-shorts';
import { SELL_KINDS } from '@/lib/trading/waiting-orders';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const symbol = z.string().trim().min(1).max(12);
const id = z.string().uuid();
const price = z.number().positive().finite();
const Asked = z.discriminatedUnion('action', [
  z.object({ action: z.literal('offer'), symbol }).strict(),
  z.object({ action: z.literal('place'), id, symbol, shares: z.number().int().min(1).max(PAPER_BOT_MAX_SHARES), limit: price, reason: LimitReasonInput.optional() }).strict(),
  z.object({ action: z.literal('sell_offer'), symbol }).strict(),
  z.object({ action: z.literal('sell_now'), symbol, shares: price, quantity: price.optional(), selectionId: id.optional(), price }).strict(),
  z.object({ action: z.literal('sell'), id, symbol, sells: z.enum(SELL_KINDS), stop: price.optional(), limit: price.optional() }).strict(),
  z.object({ action: z.literal('short_offer'), symbol }).strict(),
  z.object({ action: z.literal('short'), id, symbol, shares: z.number().int().min(1).max(PAPER_BOT_MAX_SHARES), price }).strict(),
  z.object({ action: z.literal('short_view'), id }).strict(),
  z.object({ action: z.literal('buy_back'), id, price }).strict(),
  z.object({ action: z.literal('start_again_offer') }).strict(),
  z.object({ action: z.literal('start_again'), account: id }).strict(),
  z.object({ action: z.literal('view'), id }).strict(),
  z.object({ action: z.literal('cancel'), id }).strict(),
]);

const no = (reason: string, status: number, more: object = {}, headers?: HeadersInit) => NextResponse.json({ ok: false, reason, ...more }, { status, headers });
const NOT_READ = 'Enter a company, a whole number of shares and a price.';

/**
 * Orders in the practice account. A limit buy: `offer` is what the ticket works from and `place` puts one in
 * (src/lib/trading/practice-orders.ts). A sale of shares held: `sell_offer`, `sell_now` at the latest price, and `sell`
 * for one that waits (practice-sales.ts). `view` is one waiting order's own screen and `cancel` ends it. A short
 * (practice-shorts.ts): `short_offer`, `short` to open one, `short_view` for its own screen and `buy_back` to close it.
 * `start_again_offer` and `start_again` end an account whose cash a short took below nought and open the next. Pretend
 * money only: no model is asked and no real order can be placed. The guard is the shared one, for its size and rate limits.
 */
export async function POST(request: NextRequest) {
  let placing = false;
  let selling = false;
  try {
    const guard = await guardAiRoute<unknown>(request, { scope: 'practice-orders' });
    // The guard's refusals are codes for a machine, and the ticket shows a reason as it stands.
    if (!guard.ok) {
      const { status, headers } = guard.response;
      return status === 429 ? no('Too many tries in a minute, so wait a moment and try again.', status, {}, { 'Retry-After': headers.get('Retry-After') ?? '60' }) : no(NOT_READ, status);
    }
    const asked = Asked.safeParse(guard.body);
    if (!asked.success) return no(NOT_READ, 400);
    placing = asked.data.action === 'place' || asked.data.action === 'sell' || asked.data.action === 'short';
    selling = asked.data.action === 'sell_now' || asked.data.action === 'buy_back' || asked.data.action === 'start_again';

    const reader = await alertOwner(guard);
    if (reader === 'unread') return no(SIGN_IN_UNREAD, 503);
    if (reader.owner === null) return no('Sign in to keep a pretend order.', 401, { signIn: true });

    const { data } = asked;
    if (data.action === 'offer') return NextResponse.json(await offerPracticeLimit(data.symbol));
    if (data.action === 'place') return NextResponse.json(await placePracticeLimit(data));
    if (data.action === 'sell_offer') return NextResponse.json(await offerPracticeSale(data.symbol));
    if (data.action === 'sell_now') return NextResponse.json(await sellPracticeNow({ ...data, owner: reader.owner }));
    if (data.action === 'sell') return NextResponse.json(await placePracticeSale(data));
    if (data.action === 'short_offer') return NextResponse.json(await offerPracticeShort(data.symbol));
    if (data.action === 'short') return NextResponse.json(await openPracticeShort(data));
    if (data.action === 'start_again_offer') return NextResponse.json(await offerStartAgain());
    if (data.action === 'start_again') return NextResponse.json(await startAgain({ account: data.account, owner: reader.owner }));
    if (data.action === 'short_view' || data.action === 'buy_back') {
      const short = await (data.action === 'buy_back' ? buyBackShort(data) : viewPracticeShort(data.id));
      return NextResponse.json(short, { status: short.ok || data.action === 'buy_back' ? 200 : short.gone ? 404 : 503 });
    }
    const read = await (data.action === 'view' ? viewPracticeOrder(data.id) : cancelPracticeOrder(data.id));
    return NextResponse.json(read, { status: read.ok ? 200 : read.gone ? 404 : 503 });
  } catch {
    // The same order sent again is found by its id, so pressing again is always safe.
    return no(placing ? 'Lyra could not finish that, so press it again: the order is never placed twice.' : selling ? 'Lyra could not finish that, so check your practice account before you try again.' : 'Lyra could not finish that, so try again.', 500);
  }
}
