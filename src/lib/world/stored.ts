/**
 * The recorded sessions (table world_sessions, written by workers/world_sessions): each market's
 * completed daily closes. The board takes these first and asks the live source only for what has
 * moved on since - a market that is open, a close not recorded yet, or one that trades round the clock.
 *
 * Never a requirement: no database, no table yet, a slow or refused read - all give an empty map and
 * the board is read live, exactly as before.
 */
import { env } from '@/lib/env';
import { validTimezone } from '@/lib/timezone';
import { keptRead, type KeptAnswer } from '@/lib/reads/kept-read';
import type { DailyBars } from './compute';
import contract from '../../../contracts/world/instruments.json';
import type { WorldInstrument } from './instruments';

export interface StoredSeries {
  bars: DailyBars;
  /** The newest recorded trading day, YYYY-MM-DD in the market's own time zone. */
  latest: string;
}

interface Row {
  symbol: string;
  session_date: string;
  close: number | string;
  read_at?: string;
  timezone?: string;
}

interface Market {
  timezone: string;
  open: string;
  close: string;
}

const MARKETS = contract.markets as Record<string, Market>;
/** Enough calendar days for the sixty sessions the three-month high looks at. */
const WINDOW_DAYS = 90;
/** PostgREST returns at most this many rows however many are asked for. */
const PAGE = 1000;
/** Room for ~243 instruments x ~64 sessions (about 16 pages), with half as much again to grow. */
const MAX_PAGES = 24;
/** Pages asked for together, so a dozen of them fit inside the timeout. */
const PARALLEL = 6;
const TIMEOUT_MS = 3_000;
/** The table changes four times a day, so one server instance asks at most this often. */
const MEMO_MS = 15 * 60_000;

let memo: { at: number; series: Map<string, StoredSeries> } | null = null;

/** Thirty calendar days: the eleven sessions a theme's two weeks need, long holidays included, in a third of the pages. */
const THEME_WINDOW_DAYS = 30;
const themeSessions = keptRead<Map<string, StoredSeries>>({ freshMs: MEMO_MS });

export function resetStoredSessionsForTests(): void {
  memo = null;
  themeSessions.forget();
}

export function toSeries(rows: readonly Row[]): Map<string, StoredSeries> {
  const bySymbol = new Map<string, Row[]>();
  for (const row of rows) {
    const list = bySymbol.get(row.symbol);
    if (list) list.push(row);
    else bySymbol.set(row.symbol, [row]);
  }
  const series = new Map<string, StoredSeries>();
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => a.session_date.localeCompare(b.session_date));
    if (list.length < 2) continue;
    series.set(symbol, {
      // Midday UTC and a UTC zone: the bar's day reads back as the recorded session date.
      bars: { closes: list.map((r) => Number(r.close)), times: list.map((r) => Date.parse(`${r.session_date}T12:00:00Z`) / 1000), timezone: 'UTC', period: null },
      latest: list[list.length - 1]!.session_date,
    });
  }
  return series;
}

export async function readStoredSessions(
  nowMs: number = Date.now(),
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = env.NEXT_PUBLIC_SUPABASE_URL,
  key: string | undefined = env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
): Promise<Map<string, StoredSeries>> {
  if (!url || !key) return new Map();
  if (memo && nowMs - memo.at >= 0 && nowMs - memo.at < MEMO_MS) return memo.series;
  try {
    const series = toSeries(await readRows(nowMs, WINDOW_DAYS, fetchImpl, url, key));
    memo = { at: nowMs, series };
    return series;
  } catch {
    return new Map();
  }
}

/**
 * The recorded closes the themes are worked from: fewer days, a second try, and the last good answer when neither is
 * answered (lib/reads/kept-read.ts). Home's two cards ask at the same moment and share the one read. A table with no
 * rows is not an answer here: the job writes it every market day.
 */
export async function readThemeSessions(
  nowMs: number = Date.now(),
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = env.NEXT_PUBLIC_SUPABASE_URL,
  key: string | undefined = env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
): Promise<KeptAnswer<Map<string, StoredSeries>>> {
  if (!url || !key) return { status: 'failed' };
  return themeSessions.ask(async () => {
    const series = toSeries(await readRows(nowMs, THEME_WINDOW_DAYS, fetchImpl, url, key));
    if (!series.size) throw new Error('world_sessions is empty');
    return series;
  }, { now: nowMs });
}

/** Every recorded close of the last `windowDays`, a page at a time inside one time limit. Throws when any page is not answered. */
async function readRows(nowMs: number, windowDays: number, fetchImpl: typeof fetch, url: string, key: string): Promise<Row[]> {
  const since = new Date(nowMs - windowDays * 86_400_000).toISOString().slice(0, 10);
  const rows: Row[] = [];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const page = async (index: number): Promise<Row[]> => {
    const query = `select=symbol,session_date,close&session_date=gte.${since}&order=symbol,session_date&limit=${PAGE}&offset=${index * PAGE}`;
    const res = await fetchImpl(`${url}/rest/v1/world_sessions?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store', signal });
    if (!res.ok) throw new Error('world_sessions not readable');
    return (await res.json()) as Row[];
  };
  // The first page alone: a missing table or a short one costs a single request.
  const first = await page(0);
  rows.push(...first);
  for (let from = 1, more = first.length === PAGE; more && from < MAX_PAGES; from += PARALLEL) {
    const batch = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => page(from + i)));
    for (const part of batch) rows.push(...part);
    more = batch.every((part) => part.length === PAGE);
  }
  return rows;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

/**
 * True when the recorded series is the newest there can be: the market is shut and the recorded day
 * is its last finished weekday. A holiday looks like a missing day, so it is read live. A market
 * with no closing bell is never current.
 */
export function isCurrent(instrument: WorldInstrument, latest: string, nowMs: number): boolean {
  const market = instrument.exchange ? MARKETS[instrument.exchange] : undefined;
  if (!market) return false;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: market.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(new Date(nowMs))
      .map((part) => [part.type, part.value]),
  );
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  const now = Number(parts.hour) * 60 + Number(parts.minute);
  const weekday = WEEKDAYS.includes(parts.weekday!);
  const settled = minutes(market.close) + contract.settle_minutes;
  if (weekday && now >= minutes(market.open) && now < settled) return false;

  const day = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00Z`);
  if (!(weekday && now >= settled)) {
    do day.setUTCDate(day.getUTCDate() - 1);
    while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  }
  return latest === day.toISOString().slice(0, 10);
}

/** What a read of recorded closes found: none configured (Solo has no database), a failed read, or the series. */
export type RecordedCloses = { status: 'unconfigured' } | { status: 'failed' } | { status: 'ok'; series: Map<string, StoredSeries> };

/** Two weeks of calendar days: at least two recorded sessions for every market, holidays included. */
const RECORDED_WINDOW_DAYS = 14;
/** Pages of kept readings one earlier view may ask for: six futures over six months are under one page, before any rewrite. */
const REPLAY_PAGES = 5;

/** One kept read per question asked (the symbols and how far back): the card's fortnight and the tiles' 30 sessions do not push each other out. */
const recordedMemo = new Map<string, { at: number; series: Map<string, StoredSeries> }>();

export function resetRecordedClosesForTests(): void {
  recordedMemo.clear();
}

/** How many reads are being kept, for tests. */
export function recordedClosesKeptForTests(): number {
  return recordedMemo.size;
}

const isCalendarDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day).toJSON()?.slice(0, 10) === day;

/** The recorder keeps a round-the-clock future only after its local day ends.
 * read_at dates the stored version. A later rewrite cannot prove an earlier price: that is in world_session_versions. */
function recordedFutureBy(row: Row, nowMs: number, replay: boolean): boolean {
  if (!isCalendarDay(row.session_date) || typeof row.read_at !== 'string' || typeof row.timezone !== 'string' || !row.timezone) return false;
  // The worker also writes 'UTC' when the provider omitted its zone. A historical replay
  // cannot distinguish that fallback from a supplied UTC. Preserve current reads.
  if (replay && (row.timezone === 'UTC' || !validTimezone(row.timezone))) return false;
  const stamp = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,6}))?(?:Z|[+-]\d\d:\d\d)$/.exec(row.read_at);
  if (!stamp || !isCalendarDay(stamp[1]!)) return false;
  const at = Date.parse(row.read_at);
  // Postgres retains microseconds. Date.parse drops digits after milliseconds.
  if (!Number.isFinite(at) || at > nowMs || (at === nowMs && /[1-9]/.test(stamp[2]?.slice(3) ?? ''))) return false;
  try {
    const clock = new Intl.DateTimeFormat('en-CA', { timeZone: row.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const day = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]));
    return row.session_date < `${day.year}-${day.month}-${day.day}`;
  } catch {
    return false;
  }
}

/** The newest reading of each session. A close that was rewritten has a row for each reading made by the cutoff. */
function newestReadings(rows: Row[]): Row[] {
  const newest = new Map<string, Row>();
  for (const row of rows) {
    const key = `${row.symbol} ${row.session_date}`;
    const seen = newest.get(key);
    if (!seen || Date.parse(row.read_at!) >= Date.parse(seen.read_at!)) newest.set(key, row);
  }
  return [...newest.values()];
}

/**
 * The last fortnight of recorded closes for a few symbols (Home's World markets card asks for each
 * region's indices), in one small read. Unlike readStoredSessions it says when the read failed, so
 * the card can say "could not be read" rather than "nothing recorded". Read-only: it never asks the
 * live source and never writes. A good read is kept for fifteen minutes per server instance.
 */
export async function readRecordedCloses(
  symbols: readonly string[],
  nowMs: number = Date.now(),
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = env.NEXT_PUBLIC_SUPABASE_URL,
  key: string | undefined = env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  /** How many calendar days back to read. The card needs two sessions; a 30-session line asks for more. */
  windowDays: number = RECORDED_WINDOW_DAYS,
  /** Only commodity futures supply a UTC cap and require a finished local day at read_at. */
  throughDay?: string,
  reuse: 'recent' | 'exact' = 'recent',
): Promise<RecordedCloses> {
  if (!url || !key) return { status: 'unconfigured' };
  const memoKey = `${reuse}:${throughDay ?? ''}:${windowDays}:${symbols.join(',')}`;
  const kept = recordedMemo.get(memoKey);
  if (kept && (reuse === 'exact' ? nowMs === kept.at : nowMs >= kept.at && nowMs - kept.at < MEMO_MS)) return { status: 'ok', series: kept.series };
  const since = new Date(nowMs - windowDays * 86_400_000).toISOString().slice(0, 10);
  const list = encodeURIComponent(`(${symbols.map((symbol) => `"${symbol}"`).join(',')})`);
  const fields = throughDay ? 'symbol,session_date,close,read_at,timezone' : 'symbol,session_date,close';
  const upper = throughDay
    ? `&session_date=lte.${encodeURIComponent(throughDay)}&read_at=lte.${encodeURIComponent(new Date(nowMs).toISOString())}`
    : '';
  const replay = throughDay !== undefined && reuse === 'exact';
  // A session can have several readings, so their time settles the order and no page repeats or misses one.
  const query = `select=${fields}&symbol=in.${list}&session_date=gte.${since}${upper}&order=symbol,session_date${replay ? ',read_at' : ''}&limit=${PAGE}`;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const ask = (table: string, page = 0) => fetchImpl(`${url}/rest/v1/${table}?${query}${page ? `&offset=${page * PAGE}` : ''}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: 'no-store',
    signal,
  });
  try {
    // An earlier moment is read from every reading kept (migration 167). Until that is applied there is only the last one.
    let table = replay ? 'world_session_versions' : 'world_sessions';
    let res = await ask(table);
    if (replay && res.status === 404) res = await ask((table = 'world_sessions'));
    if (!res.ok) return { status: 'failed' };
    const rows = (await res.json()) as unknown;
    if (!Array.isArray(rows)) return { status: 'failed' };
    for (let page = 1, full = rows.length >= PAGE; replay && full; page += 1) {
      // Past the last page allowed the newest closes may be missing, and an old one must not pass for the last.
      if (page === REPLAY_PAGES) return { status: 'failed' };
      const next = await ask(table, page);
      const more = next.ok ? ((await next.json()) as unknown) : null;
      if (!Array.isArray(more)) return { status: 'failed' };
      rows.push(...more);
      full = more.length >= PAGE;
    }
    // Check returned rows before selecting the latest two, even if the store ignored its filters.
    const eligible = throughDay
      ? newestReadings((rows as Row[]).filter((row) => typeof row?.session_date === 'string'
        && row.session_date >= since && row.session_date <= throughDay && recordedFutureBy(row, nowMs, reuse === 'exact')))
      : rows as Row[];
    const series = toSeries(eligible);
    // A read too old to be handed back is dropped, so the kept reads never outgrow the questions asked lately.
    for (const [question, read] of recordedMemo) if (nowMs - read.at >= MEMO_MS || nowMs - read.at < 0) recordedMemo.delete(question);
    recordedMemo.set(memoKey, { at: nowMs, series });
    return { status: 'ok', series };
  } catch {
    return { status: 'failed' };
  }
}
