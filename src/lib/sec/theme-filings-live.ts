/**
 * New 8-K filings of the companies in the themes. The daily scan's own names already have their lists kept
 * (./filings-live.ts); this reads the rest, so a filing can put any US-listed company's place in its theme in question.
 *
 * Same way of asking as that read: each company's list at most once a day, kept in the shared cache, and the page
 * finishes the read after it has answered. Only the 8-Ks are kept: no other form names what it covers.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { SecRefused, secCikMap, secGetter, SPACING_MS, submissionsUrl, type Submissions } from './client';
import { reconcileAccessions } from './filing-accession';
import { isFilingDay } from './filing-index';
import { keptFilingsFor, recentFilings, type LiveFiling } from './filings-live';
import { companyNumber, sameCompany, secTicker } from './identity';
import { SCANNED_NAMES } from './names';

const CACHE_KEY = 'sec:theme-filings:v1';
const HOUR_MS = 3_600_000;
const FRESH_MS = 24 * HOUR_MS;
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
type Kept = Record<string, KeptList>;

/** The companies this file reads: in no scan, and with a ticker SEC could list. */
const mine = (symbols: readonly string[]) => [...new Set(symbols)].filter((symbol) => !SCANNED.has(symbol) && secTicker(symbol));
const isDue = (list: KeptList | undefined, nowMs: number) => !list || !(nowMs - Date.parse(list.readAt) < FRESH_MS);

export interface ThemeFilings {
  /** How many of the companies had their list read. The others are not known, which is not "no filings". */
  read: number;
  /** When the one read longest ago was read. */
  readAt: string;
  filings: Filing[];
}

/** What is kept for these companies, asking SEC nothing. `due` says whether some lists are missing or over a day old. */
export async function keptThemeFilings(symbols: readonly string[], nowMs: number = Date.now()): Promise<{ kept: ThemeFilings | null; due: boolean }> {
  const [scanned, stored] = await Promise.all([keptFilingsFor(symbols, nowMs), cacheGet<Kept>(CACHE_KEY)]);
  const wanted = mine(symbols);
  const lists = wanted.flatMap((symbol) => (stored?.[symbol] && !stored[symbol].unread ? [stored[symbol]] : []));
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
    due: wanted.some((symbol) => isDue(stored?.[symbol], nowMs)),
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

async function pass(symbols: readonly string[], { budgetMs = 40_000, nowMs = Date.now(), fetchImpl = fetch, spacingMs = SPACING_MS }: ThemeFilingsReadOptions): Promise<void> {
  const before = (await cacheGet<Kept>(CACHE_KEY)) ?? {};
  // The one read longest ago first, so a pass cut short never leaves the same company out twice.
  const due = mine(symbols).filter((symbol) => isDue(before[symbol], nowMs)).sort((a, b) => (before[a]?.readAt ?? '').localeCompare(before[b]?.readAt ?? ''));
  if (!due.length) return;
  const { get, budget } = secGetter({ fetchImpl, spacingMs, budgetMs });
  const numbers = await secCikMap(get).catch(() => null);
  if (!numbers) return;

  const readAt = new Date(nowMs).toISOString();
  const fresh: Kept = {};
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
        if (!res.ok) continue;
        const submissions = (await res.json()) as Submissions;
        const sure = sameCompany(submissions, company.cik, ticker) && reconcileAccessions(submissions).disputed.size === 0;
        fresh[symbol] = sure
          ? { readAt, filings: recentFilings(symbol, company.cik, submissions, nowMs, readAt).filter(({ form }) => form === '8-K') }
          : { readAt, filings: [], unread: true };
      } catch (error) {
        if (error instanceof SecRefused) refused = true;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (!Object.keys(fresh).length) return;
  // Another server may have saved its own reads while this one ran: the newer read of each company stays.
  const latest = (await cacheGet<Kept>(CACHE_KEY)) ?? {};
  for (const [symbol, list] of Object.entries(fresh)) {
    if (!latest[symbol] || latest[symbol].readAt <= list.readAt) latest[symbol] = list;
  }
  await cacheSet(CACHE_KEY, latest, KEEP_SECONDS);
}
