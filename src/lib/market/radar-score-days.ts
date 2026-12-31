/**
 * Keeps the score Radar's list is ordered by, for every name it lists, once a New York session (`radar_score_days`,
 * migration 168). Radar works that score out when a page is opened, so without this a past list is gone.
 *
 * SERVER ONLY, for the daily job. It asks `buildLiveSignal`, which is what the list asks, so the two can't differ. A
 * name with no score is saved too, with the reason: a list that only kept what it ranked couldn't say what it missed.
 */
import { buildLiveSignal } from '@/lib/live-signals';
import { exchangeOf, tradingDaysBetween } from '@/lib/market-calendar';
import { lastFinishedSession } from '@/lib/price-as-of';
import { byScoreThenTicker, isKnown } from '@/lib/score-words';
import { APP_VERSION } from '@/lib/version';

export interface RadarScoreDay {
  symbol: string;
  score: number | null;
  missing: 'no-score' | 'behind' | null;
  scored_day: string | null;
}

export type SavedRadarDay =
  | {
      status: 'saved';
      day: string;
      /** Names listed, and how many of them had a score. */
      listed: number;
      scored: number;
      /** Rows this run added or filled. */
      written: number;
      /** Names whose kept score is not the one worked out just now: the source changed its prices since. */
      changedSince: number;
      /** The first names of the kept list, in Radar's order. */
      top: string[];
    }
  | { status: 'not-applied' | 'no-names' }
  | { status: 'failed'; reason: string };

type Answer = PromiseLike<{ data: unknown; error: { code?: string } | null }>;
export interface RadarScoreDb {
  /** The names the scan lists: active and scanned. */
  names: () => Answer;
  save: (day: string, app: string, rows: RadarScoreDay[]) => Answer;
  kept: (day: string) => Answer;
}

/** The same number of price reads at once as the list's own. */
const AT_ONCE = 8;
/** PostgREST and Postgres for "no such function" and "no such table": the migration has not been applied. */
const NOT_APPLIED = new Set(['PGRST202', '42883', 'PGRST205', '42P01']);

/**
 * A price answer older than this is not used. Whether a bar is a finished session is told by the clock, so an answer read
 * while the market was open would pass for the close hours later, and a kept score is never changed.
 */
const FRESH_MS = 15 * 60_000;

/** One name for one session. A score made before a session its own exchange has since held is not that session's. */
async function readName(symbol: string, day: string, now: Date): Promise<RadarScoreDay> {
  const read = await buildLiveSignal(symbol).catch(() => null);
  const score = read?.score ?? null;
  const scoredDay = read?.scoredDay ?? null;
  const readAt = Date.parse(read?.lastUpdated ?? '');
  if (!isKnown(score) || !scoredDay || scoredDay > day || !(now.getTime() - readAt < FRESH_MS)) return { symbol, score: null, missing: 'no-score', scored_day: null };
  if (tradingDaysBetween(scoredDay, day, exchangeOf(symbol)) > 0) return { symbol, score: null, missing: 'behind', scored_day: scoredDay };
  return { symbol, score, missing: null, scored_day: scoredDay };
}

async function readRadarDay(symbols: readonly string[], day: string, now: Date): Promise<RadarScoreDay[]> {
  const names = [...new Set(symbols)];
  const rows: RadarScoreDay[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, names.length) }, async () => {
    while (next < names.length) {
      const i = next++;
      rows[i] = await readName(names[i]!, day, now);
    }
  }));
  return rows;
}

export async function saveRadarScoreDay(db: RadarScoreDb, now: Date): Promise<SavedRadarDay> {
  const failed = (step: string, error: { code?: string }): SavedRadarDay =>
    NOT_APPLIED.has(error.code ?? '') ? { status: 'not-applied' } : { status: 'failed', reason: `${step} ${error.code ?? 'error'}` };

  const listed = await db.names();
  if (listed.error) return failed('names', listed.error);
  const symbols = ((listed.data ?? []) as Array<{ symbol: string }>).map((row) => String(row.symbol));
  if (symbols.length === 0) return { status: 'no-names' };

  // Any New York ticker gives New York's session.
  const day = lastFinishedSession('SPY', now);
  // Asked before a hundred prices are: without the table there is nowhere to put them.
  const before = await db.kept(day);
  if (before.error) return failed('look', before.error);
  const rows = await readRadarDay(symbols, day, now);
  const scored = rows.filter((row) => row.score !== null).length;
  // With no name read, the source was down. Nothing is saved, so a list of gaps never stands for the session.
  if (scored === 0) return { status: 'failed', reason: 'no-prices' };

  const saved = await db.save(day, APP_VERSION, rows);
  if (saved.error) return failed('save', saved.error);
  const back = await db.kept(day);
  if (back.error) return failed('read back', back.error);
  const kept = (back.data ?? []) as Array<{ symbol: string; score: number | null }>;
  const keptScore = new Map(kept.map((row) => [row.symbol, row.score]));
  if (rows.some((row) => !keptScore.has(row.symbol))) return { status: 'failed', reason: 'read back short' };
  return {
    status: 'saved',
    day,
    listed: rows.length,
    scored,
    written: typeof saved.data === 'number' ? saved.data : 0,
    changedSince: rows.filter((row) => row.score !== null && keptScore.get(row.symbol) !== row.score).length,
    top: [...kept].sort(byScoreThenTicker).slice(0, 8).map((row) => row.symbol),
  };
}
