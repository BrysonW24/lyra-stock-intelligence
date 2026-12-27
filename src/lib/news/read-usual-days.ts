/**
 * The saved daily counts behind "usual" on a company's news page (company_story_days, migration 162), read on the server
 * with the service role: the table has no policy, and what leaves here is numbers. The page works without the table: it
 * then says there is no usual yet.
 */
import { isMissingTable } from '@/lib/subscribe-store';
import { fetchAllRows } from '@/lib/supabase/paging';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { WEEKS_FOR_USUAL } from './against-usual';
import { countedAs } from './read-story-days';
import { DAYS_KEPT, nextDay } from './story-days';
import { USUAL_OVER_DAYS, YEAR_DAYS, type SavedDay } from './usual-days';

export type UsualRead =
  /** Its own days for a year and the 90 before it; its group's for this week, the 12 before it and the days a late read adds. */
  | { status: 'read'; own: SavedDay[]; group: SavedDay[] }
  /** Nothing is saved for it: the table is not there yet, or the count is switched off. */
  | { status: 'none' }
  | { status: 'unread' };

type Row = SavedDay & { rule: number };

/** `group` is the other names of its group. A list that came back cut is a failed read: half a count is a wrong one. */
export async function readUsualDays(symbol: string, group: readonly string[], now: Date): Promise<UsualRead> {
  try {
    const db = createSupabaseServiceClient();
    if (!db) return { status: 'none' };
    const own = countedAs(symbol);
    const others = [...new Set(group.map(countedAs))].filter((name) => name !== own);
    const today = now.toISOString().slice(0, 10);
    let missing = false;
    const read = async (names: string[], days: number) => names.length === 0 ? { rows: [], complete: true } : fetchAllRows<Row>(async (from, to) => {
      const answer = await db.from('company_story_days').select('symbol, day, stories, outlets, rule').in('symbol', names).gte('day', nextDay(today, -days)).order('symbol').order('day').range(from, to);
      if (isMissingTable(answer.error)) missing = true;
      return answer;
    });
    const [mine, theirs] = await Promise.all([read([own], YEAR_DAYS + USUAL_OVER_DAYS + DAYS_KEPT), read(others, (WEEKS_FOR_USUAL + 1) * 7 + DAYS_KEPT)]);
    if (missing) return { status: 'none' };
    if (!mine.complete || !theirs.complete) return { status: 'unread' };
    if (mine.rows.length === 0) return { status: 'none' };
    // Days counted under two rules are never set against each other: only the newest rule's are used.
    const rule = Math.max(...[...mine.rows, ...theirs.rows].map((row) => row.rule));
    const newest = (rows: Row[], name?: string) => rows.filter((row) => row.rule === rule).map(({ day, stories, outlets, symbol: named }) => ({ symbol: name ?? named, day, stories, outlets }));
    return { status: 'read', own: newest(mine.rows, symbol), group: newest(theirs.rows) };
  } catch {
    return { status: 'unread' };
  }
}
