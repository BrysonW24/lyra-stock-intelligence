import { timingSafeEqual } from 'node:crypto';
import { saveRadarScoreDay } from '@/lib/market/radar-score-days';
import { createSupabaseServiceClient } from '@/lib/supabase/server';

/**
 * Keeps the day's Radar scores (src/lib/market/radar-score-days.ts), from the timer in vercel.json. It runs hours after
 * the New York close, because the source can take some to send the day's close, and again an hour later to fill any name
 * the first run could not read. It answers with counts and tickers only. A saved score is never changed.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Past the ten-minute price cache: an answer kept from before the close is not the day's. */
export const fetchCache = 'force-no-store';
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from('Bearer ' + secret);
  const supplied = Buffer.from(req.headers.get('authorization') ?? '');
  return process.env.VERCEL_ENV === 'production' && !!secret && secret.length >= 32 && expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

const reply = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: Request) {
  if (!authorized(req)) return reply({ status: 'unauthorized' }, 401);
  const client = createSupabaseServiceClient();
  if (!client) return reply({ status: 'unconfigured' }, 503);
  try {
    const result = await saveRadarScoreDay({
      names: () => client.from('stock_tickers').select('symbol').eq('is_active', true).eq('scan_enabled', true).order('symbol').limit(1000),
      save: (day, app, rows) => client.rpc('save_radar_score_day', { session_day: day, app, names: rows }),
      kept: (day) => client.from('radar_score_days').select('symbol, score').eq('day', day).limit(1000),
    }, new Date());
    if (result.status === 'failed') console.error(`[radar-scores] not saved: ${result.reason}`);
    if (result.status === 'saved' && result.unasked > 0) console.warn(`[radar-scores] out of time: ${result.unasked} of ${result.listed} names not asked about, left for the next run`);
    if (result.status === 'not-applied') console.info('[radar-scores] migration 168 is not applied, so nothing was saved');
    return reply(result, result.status === 'failed' ? 503 : 200);
  } catch {
    console.error('[radar-scores] not saved: unreachable');
    return reply({ status: 'failed', reason: 'unreachable' }, 503);
  }
}
