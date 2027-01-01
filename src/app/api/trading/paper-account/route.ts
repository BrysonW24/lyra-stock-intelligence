import { after, NextResponse, type NextRequest } from 'next/server';
import { readTextCapped } from '@/lib/api/size-limit';
import { answerWithBook, practiceRequestLimit } from '@/lib/trading/device-book';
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
