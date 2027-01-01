import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { guardAiRoute } from '@/lib/api/ai-guard';
import { readTextCapped } from '@/lib/api/size-limit';
import { answerWithBook, practiceRequestLimit } from '@/lib/trading/device-book';
import { OPENING_REFUSED, type OpeningChange } from '@/lib/trading/opening-amount';
import { alertOwner, changeOpeningAmount, SIGN_IN_UNREAD } from '@/lib/trading/paper-account-repo';
import { readPracticeAccount } from '@/lib/trading/practice-orders';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Paper account analytics - the "where do I view + analyse it" surface for the paper bot.
 * Persisted + durable (per-user, RLS) for a signed-in user. With no accounts, POST carries the reader's own book.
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

/** The same, for a reader whose practice trades are kept in their own browser: POST { book }. */
export async function POST(request: NextRequest) {
  const raw = await readTextCapped(request, practiceRequestLimit());
  if (raw === null) return NextResponse.json({ ok: false }, { status: 413 });
  let sent: { book?: unknown } | null;
  try {
    sent = JSON.parse(raw) as typeof sent;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  return answerWithBook(sent?.book, GET);
}

const Asked = z.object({ startWith: z.number().int().positive() }).strict();
const STATUS: Record<Exclude<OpeningChange, 'changed'>, number> = { started: 409, not_allowed: 400, no_currency: 409, unread: 503, not_saved: 503, unsure: 503 };
const no = (reason: string, status: number, headers?: HeadersInit) => NextResponse.json({ ok: false, reason }, { status, headers });

/**
 * Change the pretend money the account starts with, before its first pretend trade or order (opening-amount.ts). The
 * guard is the shared one, for its size and rate limits: no model is asked. The answer is the same if it is sent twice.
 */
export async function PATCH(request: NextRequest) {
  try {
    const guard = await guardAiRoute<unknown>(request, { scope: 'paper-account' });
    // The guard's refusals are codes for a machine, and the sheet shows a reason as it stands.
    if (!guard.ok) {
      const { status, headers } = guard.response;
      return status === 429 ? no('Too many tries in a minute, so wait a moment and try again.', status, { 'Retry-After': headers.get('Retry-After') ?? '60' }) : no(OPENING_REFUSED.not_allowed, status);
    }
    const asked = Asked.safeParse(guard.body);
    if (!asked.success) return no(OPENING_REFUSED.not_allowed, 400);
    const reader = await alertOwner(guard);
    if (reader === 'unread') return no(SIGN_IN_UNREAD, 503);
    if (reader.owner === null || !guard.authenticated) return no('Sign in to change what you start with.', 401);
    const change = await changeOpeningAmount(asked.data.startWith);
    return change === 'changed' ? NextResponse.json({ ok: true }) : no(OPENING_REFUSED[change], STATUS[change]);
  } catch {
    return no(OPENING_REFUSED.unsure, 500);
  }
}
