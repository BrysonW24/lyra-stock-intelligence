import { NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimitShared } from '@/lib/ratelimit';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ReasonInput, ReviewInput, type KeptReason, type KeptReview, type TradeNotesRead } from '@/lib/trading/paper-reasons';
import { readTradeNotes, saveReason, saveReview } from '@/lib/trading/paper-reasons-repo';

export const dynamic = 'force-dynamic';

/**
 * What one signed-in person wrote about their own pretend trades: the reason at the buy, and the review after it. The
 * address names no trade, no stock and no person. It is never saved anywhere, asks no model, sends no message, and can
 * neither buy nor sell. A sign-in that could not be checked is a failed read, never "nobody is signed in".
 */
/** `kept`: one was there already and stands, so it is what the page shows. */
export type NoteSavedReply<Kept = KeptReason | KeptReview> = { ok: true; kept?: Kept } | { ok: false; signIn?: true };

const PRIVATE = { 'Cache-Control': 'private, no-store' };
const read = (body: TradeNotesRead, status = body.state === 'failed' ? 503 : 200) => NextResponse.json(body, { status, headers: PRIVATE });
const saved = (body: NoteSavedReply, status = 200) => NextResponse.json(body, { status, headers: PRIVATE });

const Asked = z.discriminatedUnion('action', [
  // The order's id is the one the reader's own buy was given. It only finds a trade of theirs.
  z.object({ action: z.literal('reason'), orderId: z.string().min(1).max(60), reason: ReasonInput }).strict(),
  z.object({ action: z.literal('review'), tradeId: z.string().uuid(), review: ReviewInput }).strict(),
]);

/** Two boxes of 300 letters and their names fit many times over. */
const MOST_BYTES = 8_000;

async function whoAsks() {
  const client = await createSupabaseServerClient();
  if (!client) return { client: null, userId: null, unread: false };
  const { data, error } = await client.auth.getUser();
  return { client, userId: data.user?.id ?? null, unread: !data.user && Boolean(error) && error?.name !== 'AuthSessionMissingError' };
}

export async function GET() {
  try {
    const { client, userId, unread } = await whoAsks();
    if (!client || !userId) return read({ state: unread ? 'failed' : 'signed_out' });
    const limit = await rateLimitShared(`user:${userId}`, { scope: 'trade-notes', capacity: 60, windowMs: 60_000 });
    if (!limit.allowed) return read({ state: 'failed' }, 429);
    return read(await readTradeNotes(client, userId));
  } catch {
    return read({ state: 'failed' });
  }
}

export async function POST(request: Request) {
  try {
    const { client, userId, unread } = await whoAsks();
    if (!client || !userId) return unread ? saved({ ok: false }, 503) : saved({ ok: false, signIn: true }, 401);
    const limit = await rateLimitShared(`user:${userId}`, { scope: 'trade-notes-save', capacity: 20, windowMs: 60_000 });
    if (!limit.allowed) return saved({ ok: false }, 429);
    const text = await request.text();
    if (text.length > MOST_BYTES) return saved({ ok: false }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return saved({ ok: false }, 400);
    }
    const asked = Asked.safeParse(body);
    if (!asked.success) return saved({ ok: false }, 400);
    const { data } = asked;
    const result = data.action === 'reason' ? await saveReason(client, userId, data.orderId, data.reason) : await saveReview(client, userId, data.tradeId, data.review);
    if (result.saved) return saved({ ok: true, ...(result.kept ? { kept: result.kept } : {}) });
    return saved({ ok: false }, result.why === 'no_trade' ? 404 : 503);
  } catch {
    return saved({ ok: false }, 503);
  }
}
