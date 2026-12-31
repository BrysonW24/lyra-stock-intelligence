/**
 * New 8-K filings of the companies in the themes. The daily scan's own names already have their lists kept
 * (./filings-live.ts); this reads the rest, so a filing can put any US-listed company's place in its theme in question.
 *
 * Same way of asking as that read: each company's list at most once a day, kept in the shared cache, and the page
 * finishes the read after it has answered. A list that failed is asked for again an hour later at the soonest, and a refusal
 * from SEC rests them all for that hour. Only the 8-Ks are kept: no other form names what it covers.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { SecRefused, secCikMap, secGetter, submissionsUrl, type Submissions } from './client';
import { reconcileAccessions } from './filing-accession';
import { isFilingDay } from './filing-index';
import { keptFilingsFor, recentFilings, type LiveFiling } from './filings-live';
import { companyNumber, sameCompany, secTicker } from './identity';
import { SCANNED_NAMES } from './names';

const CACHE_KEY = 'sec:theme-filings:v1';
const HOUR_MS = 3_600_000;
const FRESH_MS = 24 * HOUR_MS;
/** After a failed read or a refusal, however many pages are opened. */
const REST_MS = HOUR_MS;
/** Nobody waits for this read, so it asks at half the usual pace and leaves room for a read someone does wait for. */
const QUIET_SPACING_MS = 300;
const KEEP_SECONDS = 7 * 86_400;
const WINDOW_MS = 30 * 24 * HOUR_MS;
const CONCURRENCY = 4;
const SCANNED = new Set(SCANNED_NAMES.map(([symbol]) => symbol));

type Filing = Omit<LiveFiling, 'name'>;

/** One company's 8-Ks. `unread`: SEC's records do not point to one company for the ticker, or its list disputes itself. */
interface KeptList {
  readAt: string;
  filings: Filing[];
  unread?: true;
}
interface Kept {
  lists: Record<string, KeptList>;
  /** When a company's list was last asked for and did not come. Gone once one does. */
  failed: Record<string, string>;
  /** When SEC last refused, or did not give its list of tickers. */
  stoppedAt?: string;
}

/** The companies this file reads: in no scan, and with a ticker SEC could list. */
const mine = (symbols: readonly string[]) => [...new Set(symbols)].filter((symbol) => !SCANNED.has(symbol) && secTicker(symbol));
const within = (at: string | undefined, ms: number, nowMs: number) => at !== undefined && nowMs - Date.parse(at) < ms;

/** The companies to ask SEC for now, the one read longest ago first, so a pass cut short never leaves the same one out twice. */
function dueNow(symbols: readonly string[], kept: Kept | null, nowMs: number): string[] {
  if (within(kept?.stoppedAt, REST_MS, nowMs)) return [];
  const readAt = (symbol: string) => kept?.lists[symbol]?.readAt;
  return mine(symbols)
    .filter((symbol) => !within(readAt(symbol), FRESH_MS, nowMs) && !within(kept?.failed[symbol], REST_MS, nowMs))
    .sort((a, b) => (readAt(a) ?? '').localeCompare(readAt(b) ?? ''));
}

export interface ThemeFilings {
  /** How many of the companies had their list read. The others are not known, which is not "no filings". */
  read: number;
  /** When the one read longest ago was read. */
  readAt: string;
  filings: Filing[];
}

/** What is kept for these companies, asking SEC nothing. `due` says whether SEC should be asked for some of them now. */
export async function keptThemeFilings(symbols: readonly string[], nowMs: number = Date.now()): Promise<{ kept: ThemeFilings | null; due: boolean }> {
  const [scanned, stored] = await Promise.all([keptFilingsFor(symbols, nowMs), cacheGet<Kept>(CACHE_KEY)]);
  const lists = mine(symbols).flatMap((symbol) => stored?.lists[symbol] ?? []).filter(({ unread }) => !unread);
  const read = lists.length + (scanned?.read ?? 0);
  const from = new Date(nowMs - WINDOW_MS).toISOString().slice(0, 10);
  return {
    kept: read
      ? {
          read,
          readAt: [...lists.map(({ readAt }) => readAt), ...(scanned ? [scanned.readAt] : [])].sort()[0]!,
          filings: [...(scanned?.filings ?? []), ...lists.flatMap(({ filings }) => filings.filter(({ filed }) => isFilingDay(filed) && filed > from))],
        }
      : null,
    due: dueNow(symbols, stored, nowMs).length > 0,
  };
}

export interface ThemeFilingsReadOptions {
  budgetMs?: number;
  nowMs?: number;
  fetchImpl?: typeof fetch;
  spacingMs?: number;
}

let inFlight: Promise<void> | null = null;

/** Reads the lists that are due, inside the budget. A refusal from SEC ends it. What was read is kept, and the next view reads the rest. */
export function readThemeFilings(symbols: readonly string[], options: ThemeFilingsReadOptions = {}): Promise<void> {
  inFlight ??= pass(symbols, options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function pass(symbols: readonly string[], { budgetMs = 40_000, nowMs = Date.now(), fetchImpl = fetch, spacingMs = QUIET_SPACING_MS }: ThemeFilingsReadOptions): Promise<void> {
  const due = dueNow(symbols, await cacheGet<Kept>(CACHE_KEY), nowMs);
  if (!due.length) return;
  const { get, budget } = secGetter({ fetchImpl, spacingMs, budgetMs });
  const readAt = new Date(nowMs).toISOString();
  const numbers = await secCikMap(get).catch(() => null);
  if (!numbers) return keep({}, [], readAt, true);

  const fresh: Record<string, KeptList> = {};
  const failed: string[] = [];
  let refused = false;
  let next = 0;
  const worker = async () => {
    while (next < due.length && !refused && !budget.aborted) {
      const symbol = due[next++]!;
      const ticker = secTicker(symbol)!;
      const company = companyNumber(numbers, ticker);
      if (company.state !== 'one') {
        fresh[symbol] = { readAt, filings: [], unread: true };
        continue;
      }
      try {
        const res = await get(submissionsUrl(company.cik));
        if (!res.ok) {
          failed.push(symbol);
          continue;
        }
        const submissions = (await res.json()) as Submissions;
        const sure = sameCompany(submissions, company.cik, ticker) && reconcileAccessions(submissions).disputed.size === 0;
        fresh[symbol] = sure
          ? { readAt, filings: recentFilings(symbol, company.cik, submissions, nowMs, readAt).filter(({ form }) => form === '8-K') }
          : { readAt, filings: [], unread: true };
      } catch (error) {
        if (error instanceof SecRefused) refused = true;
        else failed.push(symbol);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await keep(fresh, failed, readAt, refused);
}

/** Another server may have saved its own reads while this one ran: the newer read of each company stays, and a failure never replaces a list. */
async function keep(fresh: Record<string, KeptList>, failed: readonly string[], at: string, stopped: boolean): Promise<void> {
  const { lists, failed: earlier, stoppedAt } = (await cacheGet<Kept>(CACHE_KEY)) ?? { lists: {}, failed: {} };
  const newer = Object.entries(fresh).filter(([symbol, list]) => !lists[symbol] || lists[symbol].readAt <= list.readAt);
  const failures = Object.entries({ ...earlier, ...Object.fromEntries(failed.map((symbol) => [symbol, at])) }).filter(([symbol]) => !fresh[symbol]);
  const rests = stopped ? at : stoppedAt;
  await cacheSet(CACHE_KEY, { lists: { ...lists, ...Object.fromEntries(newer) }, failed: Object.fromEntries(failures), ...(rests ? { stoppedAt: rests } : {}) } satisfies Kept, KEEP_SECONDS);
}
