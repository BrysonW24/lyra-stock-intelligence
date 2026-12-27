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
import { countsBySymbol, USUAL_OVER_DAYS, YEAR_DAYS, type DayCounts, type SavedDay } from './usual-days';

export type UsualRead =
  /** Its own days for a year and the 90 before it; its group's for this week, the 12 before it and the days a late read adds. */
  | { status: 'read'; own: SavedDay[]; group: SavedDay[] }
  /** Nothing is saved for it: the table is not there yet, or the count is switched off. */
  | { status: 'none' }
  | { status: 'unread' };

/** Several names' saved days, by the name asked for. A day with no count was not read, and a name with no days has none saved. */
export type CountsRead = { status: 'read'; counts: Map<string, DayCounts> } | { status: 'none' } | { status: 'unread' };

type Row = SavedDay & { rule: number };

/** The rows of these names for the last `days` days. A list that came back cut is a failed read: half a count is a wrong one. */
async function savedRows(names: readonly string[], days: number, now: Date): Promise<Row[] | 'none' | 'unread'> {
  if (names.length === 0) return [];
  const db = createSupabaseServiceClient();
  if (!db) return 'none';
  const from = nextDay(now.toISOString().slice(0, 10), -days);
  let missing = false;
  const { rows, complete } = await fetchAllRows<Row>(async (first, last) => {
    const answer = await db.from('company_story_days').select('symbol, day, stories, outlets, rule').in('symbol', [...names]).gte('day', from).order('symbol').order('day').range(first, last);
    if (isMissingTable(answer.error)) missing = true;
    return answer;
  });
  return missing ? 'none' : complete ? rows : 'unread';
}

/** Days counted under two rules are never set against each other: only the newest rule's are used. */
const newestRule = (rows: readonly Row[]) => rows.reduce((newest, { rule }) => Math.max(newest, rule), 0);

/** One company and the other names of its group. */
export async function readUsualDays(symbol: string, group: readonly string[], now: Date): Promise<UsualRead> {
  try {
    const own = countedAs(symbol);
    const others = [...new Set(group.map(countedAs))].filter((name) => name !== own);
    const [mine, theirs] = await Promise.all([savedRows([own], YEAR_DAYS + USUAL_OVER_DAYS + DAYS_KEPT, now), savedRows(others, (WEEKS_FOR_USUAL + 1) * 7 + DAYS_KEPT, now)]);
    if (mine === 'none' || theirs === 'none') return { status: 'none' };
    if (mine === 'unread' || theirs === 'unread') return { status: 'unread' };
    if (mine.length === 0) return { status: 'none' };
    const rule = newestRule([...mine, ...theirs]);
    const newest = (rows: Row[], name?: string) => rows.filter((row) => row.rule === rule).map(({ day, stories, outlets, symbol: named }) => ({ symbol: name ?? named, day, stories, outlets }));
    return { status: 'read', own: newest(mine, symbol), group: newest(theirs) };
  } catch {
    return { status: 'unread' };
  }
}

/** Many names at once, for a page that sets each against its own usual. Ask for the days drawn and `USUAL_OVER_DAYS` before them, and no more. */
export async function readDayCounts(symbols: readonly string[], days: number, now: Date): Promise<CountsRead> {
  try {
    const rows = await savedRows([...new Set(symbols.map(countedAs))], days, now);
    if (typeof rows === 'string') return { status: rows };
    const rule = newestRule(rows);
    const found = countsBySymbol(rows.filter((row) => row.rule === rule));
    return { status: 'read', counts: new Map(symbols.map((symbol) => [symbol, found.get(countedAs(symbol)) ?? new Map()])) };
  } catch {
    return { status: 'unread' };
  }
}
