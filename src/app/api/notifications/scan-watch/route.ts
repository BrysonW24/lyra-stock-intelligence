import { timingSafeEqual } from 'node:crypto';
import { checkScanIsCurrent } from '@/lib/notifications/scan-late';
import { createSupabaseServiceClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const reply = (result: string, status = 200) =>
  Response.json({ result }, { status, headers: { 'Cache-Control': 'private, no-store' } });

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from('Bearer ' + secret);
  const supplied = Buffer.from(req.headers.get('authorization') ?? '');
  return (
    process.env.VERCEL_ENV === 'production' &&
    !!secret &&
    secret.length >= 32 &&
    expected.length === supplied.length &&
    timingSafeEqual(expected, supplied)
  );
}

/**
 * Asks whether scans are still finishing, while the US market is open. The briefings job asks the same at its own
 * starts, and none of those falls between 7:10pm and 8am in Sydney, which is the whole US session. It is started by the
 * app's host and not by GitHub, where the scan itself is started. It writes only to the owner's ops chat, without a
 * sound because it is night there, and once for an outage. The briefings job still tells it with a sound in the morning.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return reply('unauthorized', 401);
  const client = createSupabaseServiceClient();
  if (!client) return reply('unconfigured', 503);
  await checkScanIsCurrent(client, Date.now(), { silent: true });
  // What it found is not said here: the answer is for the host's own log.
  return reply('checked');
}
