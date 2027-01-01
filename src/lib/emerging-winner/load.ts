/**
 * Server-side loader for the Emerging Winner Engine research queue. Reads the newest FINISHED run's
 * predictions (candidate_count set and equal to its rows) from the immutable ledger (migration 056) via
 * the anon key (RLS: read-only), every page of it. Demo-safe: with no Supabase it returns the generated
 * DEMO_QUEUE (labelled illustrative). With no run, or no run with a complete result (a run with no rows counts as unfinished), it
 * returns an EMPTY queue marked `empty` with the reason, so a page can say which; a reader that wants
 * the illustrative set (the Model Lab) reads DEMO_QUEUE itself. A failed read, of any page, is
 * `unavailable` - samples must never stand in for a run that could not be loaded.
 * The Python worker owns every number; this only reads them back.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { stoppedModel } from '@/lib/models/standing';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { DEMO_QUEUE } from './demo';
import type { EmergingWinnerQueue, EmergingWinnerResult, EWCompanyFacts } from './types';

const SHADOW_NOTE =
  'Beta: predictions are computed and logged to an immutable ledger. The classifier now carries real ' +
  'historical backtest evidence, but results are not surfaced as truth until live calibration on ' +
  'matured ledger outcomes earns it. Research only, never advice.';

const UNAVAILABLE: EmergingWinnerQueue = {
  queue: [],
  generated_at: null,
  engine_version: '',
  demo: false,
  unavailable: true,
  note: 'The latest run could not be loaded. Reload in a minute.',
};

/** Rows per read. A run scores about 300 companies, so it takes more than one page: every page is read. */
export const PAGE = 200;
/** A run is never this long; the stop keeps a misbehaving read from looping. */
const MAX_PAGES = 50;

/** The Model Lab runs on the illustrative set, labelled as such, when there is no finished run to show. */
export function queueForLab(ew: EmergingWinnerQueue): EmergingWinnerQueue {
  return ew.empty ? DEMO_QUEUE : ew;
}

/** How many recent runs to look through for the newest finished one. */
const RUNS_TO_CHECK = 5;

type EmptyReason = NonNullable<EmergingWinnerQueue['empty']>;

/** No list to show, and why. The queue is empty: the illustrative names never stand in for a run. */
function nothingToShow(empty: EmptyReason): EmergingWinnerQueue {
  return {
    queue: [],
    generated_at: 'runAt' in empty ? empty.runAt : null,
    engine_version: '',
    demo: false,
    empty,
    note: SHADOW_NOTE,
  };
}

interface RunRow {
  id: string;
  started_at: string;
  engine_version: string;
  candidate_count: number | null;
}

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

type FinishedRun =
  | { status: 'unavailable' }
  | { status: 'none'; empty: EmptyReason }
  | { status: 'found'; run: RunRow; count: number; newest: RunRow };

/** The newest finished run among the recent ones, by the rule below. It reads no names. */
async function newestFinishedRun(supabase: Client): Promise<FinishedRun> {
  const { data: runs, error: runErr } = await supabase
    .from('emerging_winner_runs')
    .select('id, started_at, engine_version, candidate_count')
    .order('started_at', { ascending: false })
    .limit(RUNS_TO_CHECK);
  if (runErr) return { status: 'unavailable' };
  if (!runs || runs.length === 0) return { status: 'none', empty: { reason: 'no_run' } };

  // The worker writes the run row first, its names in batches of 200, and candidate_count last. A run
  // is finished only when candidate_count matches the rows it holds; one still being written, or one
  // that stopped part way, is passed over for the newest finished run before it, shown with its own date.
  for (const run of runs as RunRow[]) {
    const { count, error: countErr } = await supabase
      .from('emerging_winner_predictions')
      .select('id', { count: 'exact', head: true })
      .eq('run_id', run.id);
    if (countErr || typeof count !== 'number') return { status: 'unavailable' };
    // 0 rows and a count of 0 is also how a run just started, or one that died, looks: never "finished".
    if (typeof run.candidate_count !== 'number' || count !== run.candidate_count || count === 0) continue;
    return { status: 'found', run, count, newest: runs[0] as RunRow };
  }
  return { status: 'none', empty: { reason: 'unfinished', runAt: (runs[0] as RunRow).started_at } };
}

export async function loadEmergingWinnerQueue(): Promise<EmergingWinnerQueue> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return DEMO_QUEUE;
  const stopped = stoppedModel('emerging-winner');
  if (stopped) return nothingToShow({ reason: 'stopped', on: stopped.on });

  try {
    const found = await newestFinishedRun(supabase);
    if (found.status === 'unavailable') return UNAVAILABLE;
    if (found.status === 'none') return nothingToShow(found.empty);
    const { run, count, newest } = found;
    const rows = await readRun<{ payload: EmergingWinnerResult }>(supabase, run.id, 'payload');
    // One failed page, or a count that moved under the read, fails the whole read: a part of a run is never shown.
    if (!rows || rows.length !== count) return UNAVAILABLE;
    return { queue: rows.map((row) => row.payload), ...aboutRun(run, newest) };
  } catch {
    return UNAVAILABLE;
  }
}

/**
 * The same run with one company in its queue, for a name opened: the whole run comes to over 2 MB. The queue is empty
 * when the run does not hold the name. `symbol` is a ticker in capitals, as the worker stores it.
 */
export async function loadEmergingWinnerName(symbol: string): Promise<EmergingWinnerQueue> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ...DEMO_QUEUE, queue: DEMO_QUEUE.queue.filter((company) => company.symbol === symbol) };
  const stopped = stoppedModel('emerging-winner');
  if (stopped) return nothingToShow({ reason: 'stopped', on: stopped.on });
  try {
    const found = await newestFinishedRun(supabase);
    if (found.status === 'unavailable') return UNAVAILABLE;
    if (found.status === 'none') return nothingToShow(found.empty);
    const { data, error } = await supabase.from('emerging_winner_predictions').select('payload').eq('run_id', found.run.id).eq('symbol', symbol).limit(1);
    if (error || !data) return UNAVAILABLE;
    return { queue: (data as { payload: EmergingWinnerResult }[]).map((row) => row.payload), ...aboutRun(found.run, found.newest) };
  } catch {
    return UNAVAILABLE;
  }
}

const aboutRun = (run: RunRow, newest: RunRow) => ({
  generated_at: run.started_at,
  engine_version: run.engine_version,
  demo: false,
  note: SHADOW_NOTE,
  ...(run.id !== newest.id ? { passedOver: { runAt: newest.started_at } } : {}),
});

const FACTS = 'symbol:payload->>symbol,archetype:payload->>archetype,market_cap:payload->market_cap,blocked:payload->risk->blocked';

/**
 * The same run for the Model Lab's page. Its companies come to over 2 MB, and until a run starts the page only counts
 * them, so it is sent what it counts by (`waiting`) and the rest stays here. With no finished run, or the model stopped, the illustrative set.
 */
export async function loadLabQueue(): Promise<EmergingWinnerQueue> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return DEMO_QUEUE;
  if (stoppedModel('emerging-winner')) return DEMO_QUEUE;
  try {
    const found = await newestFinishedRun(supabase);
    if (found.status === 'unavailable') return UNAVAILABLE;
    if (found.status === 'none') return queueForLab(nothingToShow(found.empty));
    const { run, count, newest } = found;
    const rows = await readRun<{ [Fact in keyof EWCompanyFacts]: EWCompanyFacts[Fact] | null }>(supabase, run.id, FACTS);
    if (!rows || rows.length !== count) return UNAVAILABLE;
    const companies = rows.map(({ symbol, archetype, market_cap, blocked }) => ({ symbol: symbol ?? '', archetype: archetype ?? '', market_cap, blocked }));
    return { queue: [], ...aboutRun(run, newest), waiting: { companies } };
  } catch {
    return UNAVAILABLE;
  }
}

/** Whether this site's stored runs hold a finished one. 'unknown' is a read that failed or ran out of time. */
export type EngineRunState = 'ran' | 'not-run' | 'unknown';

const RUN_STATE_KEY = 'emerging-winner:run-state:v1';
const RUN_STATE_TTL_SECONDS = 30 * 60;
const RUN_STATE_WAIT_MS = 2500;

/**
 * The finished-run rule above without reading the run's names, for a page that only says whether the
 * engine is switched on here (the landing page). With no Supabase there are no stored runs, so the
 * answer is 'not-run'. The answer is remembered for half an hour; a failed or slow read is 'unknown',
 * is never remembered and never stands in for a run.
 */
export async function engineRunState(): Promise<EngineRunState> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return 'not-run';
  const remembered = await cacheGet<EngineRunState>(RUN_STATE_KEY);
  if (remembered === 'ran' || remembered === 'not-run') return remembered;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = newestFinishedRun(supabase).then((found): EngineRunState => (found.status === 'found' ? 'ran' : found.status === 'none' ? 'not-run' : 'unknown'));
    const late = new Promise<EngineRunState>((resolve) => {
      timer = setTimeout(() => resolve('unknown'), RUN_STATE_WAIT_MS);
    });
    const state = await Promise.race([read, late]);
    if (state !== 'unknown') await cacheSet(RUN_STATE_KEY, state, RUN_STATE_TTL_SECONDS);
    return state;
  } catch {
    return 'unknown';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Every row of one run, page by page, or null if any page fails or the read never ends. */
async function readRun<Row>(supabase: Client, runId: string, columns: string): Promise<Row[] | null> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data: preds, error: predErr } = await supabase
      .from('emerging_winner_predictions')
      .select(columns)
      .eq('run_id', runId)
      .order('surfaced', { ascending: false })
      .order('priority_score', { ascending: false })
      .order('id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (predErr || !preds) return null;
    rows.push(...(preds as unknown as Row[]));
    if (preds.length < PAGE) return rows;
  }
  return null;
}
