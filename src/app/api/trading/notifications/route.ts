import { NextResponse, type NextRequest } from 'next/server';
import { readTextCapped } from '@/lib/api/size-limit';
import { answerWithBook, practiceRequestLimit } from '@/lib/trading/device-book';
import { listFlags, unreadCount, markAllRead, DEMO_OWNER } from '@/lib/trading/notifications-store';
import { activeChannels } from '@/lib/trading/notify-delivery';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { nobodySignedIn } from '@/lib/trading/paper-account-repo';

export const dynamic = 'force-dynamic';

/**
 * The flag feed is owner-scoped. On a site with no accounts (no Supabase) it is in the book the reader's
 * own browser keeps and sends, and the server holds none. On a CONFIGURED deploy the feed is
 * per-user: a signed-in caller only ever sees their OWN flags (keyed by user id), and signed-out
 * visitors are refused entirely - the store never leaks one operator's fills/approvals to another.
 */
async function resolveFeedOwner(): Promise<{ owner: string } | { denied: NextResponse }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { owner: DEMO_OWNER }; // the book this request carried
  const { data, error } = await supabase.auth.getUser();
  // Not checked is not signed out: the page asks again after this, and stops for good after a 401.
  if (!data.user && !nobodySignedIn(error)) return { denied: NextResponse.json({ ok: false }, { status: 503 }) };
  if (!data.user) return { denied: NextResponse.json({ ok: false, error: 'Sign in to view bot notifications.' }, { status: 401 }) };
  return { owner: data.user.id };
}

type FeedRequest = { read?: boolean; book?: unknown } | null;

/** What the request sent, or null when it is not JSON. A const in POST, so the closure below reads its real type. */
function parseBody(raw: string): FeedRequest {
  try {
    return JSON.parse(raw) as FeedRequest;
  } catch {
    return null;
  }
}

/** GET the caller's paper-bot flag feed + which delivery channels are live. */
export async function GET() {
  const resolved = await resolveFeedOwner();
  if ('denied' in resolved) return resolved.denied;
  const { owner } = resolved;
  return NextResponse.json({ flags: listFlags(owner, 20), unread: unreadCount(owner), channels: activeChannels() });
}

/**
 * POST { read: true } marks the caller's feed read (clears their unread badge). POST { book } is the GET above, for a
 * reader whose alerts are kept in their own browser.
 */
export async function POST(req: NextRequest) {
  const raw = await readTextCapped(req, practiceRequestLimit());
  if (raw === null) return NextResponse.json({ ok: false }, { status: 413 });
  const body = parseBody(raw);
  return answerWithBook(body?.book, async () => {
    if (body?.book !== undefined && !body.read) return GET();
    const resolved = await resolveFeedOwner();
    if ('denied' in resolved) return resolved.denied;
    const { owner } = resolved;
    if (body?.read) markAllRead(owner);
    return NextResponse.json({ ok: true, unread: unreadCount(owner) });
  });
}
