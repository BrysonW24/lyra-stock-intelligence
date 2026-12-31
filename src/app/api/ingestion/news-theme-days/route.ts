import { timingSafeEqual } from 'node:crypto';
import type { StoryTag } from '@/lib/news/story-days';
import { saveThemeDay } from '@/lib/news/theme-days';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServiceClient } from '@/lib/supabase/server';

/**
 * Keeps the day's stories by theme (src/lib/news/theme-days.ts), from the timer in vercel.json. It runs after the evening
 * news read, and again after the early morning one in case the first left a company out. It answers with counts and
 * tickers only. A whole count is never changed.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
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
    const result = await saveThemeDay({
      names: () => client.from('stock_tickers').select('symbol').eq('is_active', true).eq('scan_enabled', true).order('symbol').limit(1000),
      reads: () => client.from('hype_scores').select('ticker, computed_at').order('ticker').limit(1000),
      tags: (from, to) => fetchAllRows<StoryTag>((first, last) =>
        client.from('ticker_news_map').select('ticker, headline, source, published_at').gte('published_at', from).lte('published_at', to)
          .order('published_at').order('ticker').order('headline').order('source').range(first, last)),
      save: (row, app) => client.rpc('save_news_theme_day', {
        session_day: row.session, to_minutes: row.minutes, whole: row.complete, story_count: row.stories, by_theme: row.themes,
        followed: row.companies, not_read: row.unread, app,
      }),
      kept: (sessions) => client.from('news_theme_days').select('session, minutes, complete, stories, themes, companies, unread').in('session', sessions),
    }, new Date());
    if (result.status === 'failed') console.error(`[news-theme-days] not saved: ${result.reason}`);
    if (result.status === 'saved' && !result.complete) console.warn(`[news-theme-days] part of a count: ${result.unread.length} of ${result.companies} companies not read whole since the close (${result.unread.join(', ')})`);
    if (result.status === 'not-applied') console.info('[news-theme-days] migration 179 is not applied, so nothing was saved');
    return reply(result, result.status === 'failed' ? 503 : 200);
  } catch {
    console.error('[news-theme-days] not saved: unreachable');
    return reply({ status: 'failed', reason: 'unreachable' }, 503);
  }
}
