/**
 * Recent filings for the scanned names, read by the server from SEC EDGAR (row 524). /filings showed only
 * an example set; this lists what each company actually filed in the last 30 days - the form, the day,
 * what SEC's index says it covers - each linked to the filing itself. No summary is written for it:
 * the reader opens the original.
 *
 * Same shape as the fundamentals read (./read.ts): each company's filing index is read at most every
 * twelve hours and kept in the shared cache, one view reads what it can inside its budget, and the page
 * finishes the rest after it has answered.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { SCANNED_NAMES } from './names';
import { archiveUrl, secCikMap, secGetter, SecRefused, submissionsUrl, SPACING_MS, type Submissions } from './client';
import { accessionFromUrl, isAccession, reconcileAccessions } from './filing-accession';
import { acceptanceKey, indexStart, isAcceptanceTime, isFilingDay, linkedReports, reachedIndex, type IndexedFiling } from './filing-index';
import { companyNumber, sameCompany } from './identity';
import { joinOlder, olderFiles, olderFileUrl } from './older-filings';

const CACHE_KEY = 'sec:filings:v1';
/** One company's indexed reports. A key of its own per company: three years of reports for every name is too much for one value. */
const INDEX_KEY = (symbol: string) => `sec:filing-index:v1:${symbol}`;
const FRESH_MS = 12 * 3_600_000;
const KEEP_SECONDS = 7 * 86_400;
const WINDOW_DAYS = 30;
const CONCURRENCY = 4;
const MAX_ROWS = 60;

/** The forms a reader of company news cares about. 20-F and 6-K are what foreign issuers (ASML, ARM) file. */
export const FORM_WORDS: Record<string, string> = {
  '8-K': 'Current report',
  '10-Q': 'Quarterly report',
  '10-K': 'Annual report',
  '20-F': 'Annual report (foreign issuer)',
  '6-K': 'Report from a foreign issuer',
  'S-1': 'Registration statement',
  'S-3': 'Registration statement',
};

/** The 8-K items people most often need named; any other item is shown by its number. */
const ITEM_WORDS: Record<string, string> = {
  '1.01': 'material agreement',
  '1.02': 'agreement ended',
  '1.03': 'bankruptcy or receivership',
  '1.05': 'material cybersecurity incident',
  '2.01': 'acquisition or sale completed',
  '2.02': 'results of operations',
  '2.03': 'new debt',
  '2.05': 'restructuring costs',
  '2.06': 'impairment',
  '3.01': 'listing notice',
  '4.01': 'change of auditor',
  '4.02': 'earlier accounts no longer relied on',
  '5.02': 'director or officer change',
  '5.03': 'bylaw change',
  '5.07': 'shareholder vote',
  '7.01': 'Regulation FD disclosure',
  '8.01': 'other events',
};

export interface LiveFiling {
  symbol: string;
  name: string;
  form: string;
  filed: string;
  /** In words, from SEC's own index: "Current report: results of operations". */
  covers: string;
  url: string;
  readAt: string;
  /** SEC's number for the filing, the last day of the period reported on, and when SEC accepted it, as SEC's list gives them. Rows read before 24 Dec 2026 have none of the three. */
  accession?: string;
  period?: string;
  acceptedAt?: string;
}

/** One company's reports back three years, each tied to its amendments and to the period before (./filing-index.ts). */
export interface CompanyFilingIndex {
  readAt: string;
  cik: number;
  filings: IndexedFiling[];
  /** The first day from which every report is known to be listed (./filing-index.ts). Null, or missing on an index kept before it was worked out: not known. */
  reach?: string | null;
}

interface CompanyFilings {
  readAt: string;
  /** SEC's records do not point to one company for the ticker, so no filings are listed. */
  unclear?: true;
  /** SEC's ticker list does not hold the name, so no list was read for it: its empty list says nothing. */
  notListed?: true;
  /** One accession has different metadata in the same list. Only the undisputed rows are kept. */
  conflicting?: true;
  /** The days it filed an amendment to a form listed here. Amendments are not listed. Left out when there are none. */
  amended?: string[];
  filings: Omit<LiveFiling, 'name'>[];
}

export interface LiveFilingsBoard {
  rows: LiveFiling[];
  /** The filings of the window after `rows`, for /filings, which counts them all by kind. */
  older?: LiveFiling[];
  /** Tickers SEC's records do not tie to one company: nothing is listed for them. Left out when there are none. */
  unclear?: string[];
  /** Queried tickers without an SEC listing, distinct from companies still to read. */
  notListed?: string[];
  /** Tickers with conflicting entries withheld from their otherwise matched lists. */
  conflicting?: string[];
  /** Tickers that filed an amendment in the window, which is not in `rows`. */
  amended?: string[];
  /** Every filing found in the window, before the list is cut to the newest few. Older boards lack it. */
  total?: number;
  /** Companies whose index has been read. */
  read: number;
  /** Companies not read yet in this pass: another pass reads them. */
  pending: number;
  /** True when nothing could be read at all. */
  unavailable: boolean;
  /** When the company read longest ago was read: every row is at least this fresh. Older boards lack it. */
  readAt?: string;
}

/** Pure: what a filing covers, in words. Exhibit-only 8-K items (9.01) are left out of the words. */
export function filingCovers(form: string, items: string | undefined): string {
  const base = FORM_WORDS[form] ?? form;
  if (form !== '8-K' || !items) return base;
  const named = items.split(',').map((item) => item.trim()).filter((item) => item && item !== '9.01');
  if (!named.length) return base;
  return `${base}: ${named.map((item) => ITEM_WORDS[item] ?? `item ${item}`).join(', ')}`;
}

/** The last filing day outside the window at `nowMs`: a filing counts only when it was filed after it. */
function windowStart(nowMs: number): string {
  return new Date(nowMs - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
}

type RecentRow = CompanyFilings['filings'][number];

/** Keep the filing-day groups. Within one ticker, use the index's display order for equal clocks.
 * Two rows without a clock retain their source order. */
function recentOrder(a: RecentRow, b: RecentRow): number {
  const group = b.filed.localeCompare(a.filed) || (a.symbol ?? '').localeCompare(b.symbol ?? '');
  if (group) return group;
  if (!a.acceptedAt || !b.acceptedAt) return Number(Boolean(b.acceptedAt)) - Number(Boolean(a.acceptedAt));
  return acceptanceKey(b.acceptedAt).localeCompare(acceptanceKey(a.acceptedAt))
    || (b.accession ?? b.url).localeCompare(a.accession ?? a.url);
}

/** Recheck v1 rows too. SEC's written filing day sets the window, even for an evening acceptance.
 * Match reachedIndex's next-day allowance. A bad optional time or period leaves the filing usable. */
function inWindow(rows: CompanyFilings['filings'], nowMs: number): CompanyFilings['filings'] {
  const start = windowStart(nowMs);
  const end = new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
  const seen = new Set<string>();
  return rows.flatMap(({ acceptedAt, period, ...row }) => {
    if (!isFilingDay(row.filed) || row.filed <= start || row.filed > end) return [];
    const time = isAcceptanceTime(acceptedAt) ? acceptedAt : undefined;
    if (time && time.slice(0, 10) > end) return [];
    // Old cache entries can repeat a row. Never merge two tickers, documents or distinct accessions.
    if (row.accession) {
      const key = JSON.stringify([row.symbol, row.accession, row.url, row.form, row.filed, row.covers, period, acceptedAt, row.readAt]);
      if (seen.has(key)) return [];
      seen.add(key);
    }
    return [{
      ...row,
      ...(isFilingDay(period) && period <= row.filed ? { period } : {}),
      ...(time ? { acceptedAt: time } : {}),
    }];
  }).sort(recentOrder);
}

/** Pure: one company's filings of the kinds above in the window, newest first. */
export function recentFilings(symbol: string, cik: number, submissions: Submissions, nowMs: number, readAt: string): CompanyFilings['filings'] {
  return recentList(symbol, cik, submissions, nowMs, readAt).filings;
}

function recentList(symbol: string, cik: number, submissions: Submissions, nowMs: number, readAt: string): CompanyFilings {
  const recent = submissions.filings?.recent;
  const start = windowStart(nowMs);
  const out: CompanyFilings['filings'] = [];
  const { first, disputed } = reconcileAccessions(submissions);
  let conflicting = false;
  const amended: string[] = [];
  (recent?.form ?? []).forEach((form, index) => {
    const filed = recent?.filingDate?.[index];
    const accession = recent?.accessionNumber?.[index];
    const doc = recent?.primaryDocument?.[index];
    if (form.endsWith('/A') && FORM_WORDS[form.slice(0, -2)] && isFilingDay(filed) && filed > start && accession && !disputed.has(accession)) amended.push(filed);
    if (!FORM_WORDS[form] || !filed || !accession || !doc || filed <= start) return;
    if (disputed.has(accession)) {
      conflicting = true;
      return;
    }
    if (first.get(accession) !== index) return;
    const period = recent?.reportDate?.[index];
    const acceptedAt = recent?.acceptanceDateTime?.[index];
    out.push({
      symbol, form, filed, covers: filingCovers(form, recent?.items?.[index]), url: archiveUrl(cik, accession, doc), readAt,
      ...(isAccession(accession) ? { accession } : {}),
      period, acceptedAt,
    });
  });
  return { readAt, filings: inWindow(out, nowMs), ...(conflicting ? { conflicting: true } : {}), ...(amended.length ? { amended } : {}) };
}

/** Reconcile source fields per saved company, before trimming old rows or rebuilding links.
 * Repeated reads and old derived links are not new evidence. A dispute survives further copies. */
function savedRows<T>(rows: T[], identify: (row: T) => [string, string | null]) {
  const byId = new Map<string, { row: T; source: string } | null>();
  for (const row of rows) {
    const [id, source] = identify(row);
    const prior = byId.get(id);
    if (source === null || prior === null || (prior && prior.source !== source)) byId.set(id, null);
    else if (!prior) byId.set(id, { row, source });
  }
  const filings = [...byId.values()].flatMap((copy) => copy ? [copy.row] : []);
  return { filings, disputed: filings.length !== byId.size };
}

function checkedCompany(symbol: string, company: CompanyFilings | undefined, nowMs: number): CompanyFilings | undefined {
  if (!company) return undefined;
  if (company.unclear || company.notListed) return { ...company, filings: [] };
  // Keep the existing next-day allowance and discard impossible future copies. A genuine
  // older filing can contradict an in-window copy, even if only its archive URL carries the ID.
  const end = new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
  const candidates = company.filings.filter(({ filed, acceptedAt }) => isFilingDay(filed) && filed <= end &&
    (!isAcceptanceTime(acceptedAt) || acceptedAt.slice(0, 10) <= end));
  const { filings, disputed } = savedRows(candidates, (row) => {
    const linked = accessionFromUrl(row.url);
    const id = row.accession ?? linked ?? row.url;
    if (row.symbol !== symbol || (linked && linked !== id)) return [id, null];
    return [id, JSON.stringify([row.form, row.filed, row.url, row.period, row.acceptedAt, row.covers])];
  });
  return { ...company, filings, ...(disputed ? { conflicting: true } : {}) };
}

/**
 * The report index kept for one scanned name, or null when its filing list has not been read since the
 * index began. It never asks SEC: the filings read above fills it, each company at most every twelve hours.
 */
export async function keptFilingIndex(symbol: string): Promise<CompanyFilingIndex | null> {
  const ticker = symbol.toUpperCase();
  if (!SCANNED_NAMES.some(([scanned]) => scanned === ticker)) return null;
  const index = await cacheGet<CompanyFilingIndex>(INDEX_KEY(ticker));
  // Legacy links and ordering may already depend on an invalid clock. Wait for the next normal refresh.
  if (index?.filings.some(({ acceptedAt }) => acceptedAt != null && !isAcceptanceTime(acceptedAt))) return null;
  if (!index) return null;
  const { filings, disputed } = savedRows(index.filings, (row) => [
    row.accession, JSON.stringify([row.form, row.filed, row.period, row.acceptedAt, row.doc]),
  ]);
  return { ...index, filings: linkedReports(filings), ...(disputed ? { reach: null } : {}) };
}

export interface KeptFilings {
  /** Filings from matched lists with no conflicts, newest first. */
  rows: Omit<LiveFiling, 'name'>[];
  /** Scanned companies whose list has been read, of how many. */
  read: number;
  of: number;
  /** When the company read longest ago was read. */
  readAt: string;
}

/** What is kept for the scanned names, asking SEC nothing. Null when nothing has been read: that is not "no filings". */
export async function keptRecentFilings(nowMs: number = Date.now()): Promise<KeptFilings | null> {
  const kept = await cacheGet<Record<string, CompanyFilings>>(CACHE_KEY);
  const companies = SCANNED_NAMES.flatMap(([symbol]) => {
    const company = checkedCompany(symbol, kept?.[symbol], nowMs);
    return company && !company.unclear && !company.notListed && !company.conflicting ? [company] : [];
  });
  if (!companies.length) return null;
  return {
    rows: inWindow(companies.flatMap((company) => company.filings), nowMs),
    read: companies.length,
    of: SCANNED_NAMES.length,
    readAt: companies.map((company) => company.readAt).sort()[0]!,
  };
}

/**
 * The kept filings of the last 30 days for these companies, in one read, asking SEC nothing. `read` counts those whose
 * list was read, matched and undisputed: a company outside the scan never is. Null when none was, which is not "no filings".
 */
export async function keptFilingsFor(symbols: readonly string[], nowMs: number = Date.now()): Promise<{ read: number; readAt: string; filings: Omit<LiveFiling, 'name'>[] } | null> {
  const wanted = new Set(symbols);
  const kept = await cacheGet<Record<string, CompanyFilings>>(CACHE_KEY);
  const companies = SCANNED_NAMES.flatMap(([symbol]) => {
    const company = wanted.has(symbol) ? checkedCompany(symbol, kept?.[symbol], nowMs) : undefined;
    return company && !company.unclear && !company.notListed && !company.conflicting ? [company] : [];
  });
  if (!companies.length) return null;
  return {
    read: companies.length,
    readAt: companies.map((company) => company.readAt).sort()[0]!,
    filings: inWindow(companies.flatMap((company) => company.filings), nowMs),
  };
}

export interface FilingsReadOptions {
  budgetMs?: number;
  nowMs?: number;
  fetchImpl?: typeof fetch;
  spacingMs?: number;
}

let inFlight: Promise<LiveFilingsBoard> | null = null;

export function readSecFilings(options: FilingsReadOptions = {}): Promise<LiveFilingsBoard> {
  inFlight ??= pass(options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function pass({ budgetMs = 6_000, nowMs = Date.now(), fetchImpl = fetch, spacingMs = SPACING_MS }: FilingsReadOptions): Promise<LiveFilingsBoard> {
  const kept = (await cacheGet<Record<string, CompanyFilings>>(CACHE_KEY)) ?? {};
  const due = SCANNED_NAMES.map(([symbol]) => symbol).filter((symbol) => !kept[symbol] || nowMs - Date.parse(kept[symbol].readAt) >= FRESH_MS);

  if (due.length) {
    const { get, budget } = secGetter({ fetchImpl, spacingMs, budgetMs });
    let ciks: Record<string, number> | null = null;
    try {
      ciks = await secCikMap(get);
    } catch {
      ciks = null;
    }
    if (ciks) {
      let refused = false;
      let next = 0;
      const worker = async () => {
        while (next < due.length && !refused && !budget.aborted) {
          const symbol = due[next++]!;
          const ticker = symbol.replace('.', '-');
          const company = companyNumber(ciks!, ticker);
          const readAt = new Date(nowMs).toISOString();
          if (company.state !== 'one') {
            kept[symbol] = { readAt, filings: [], ...(company.state === 'two' ? { unclear: true as const } : { notListed: true as const }) };
            continue;
          }
          const { cik } = company;
          try {
            const res = await get(submissionsUrl(cik));
            if (res.ok) {
              const submissions = (await res.json()) as Submissions;
              // An index for another company, or one that does not list this ticker, lists nothing here. It is kept as
              // unclear, so SEC is asked again at the next due read, not on every view.
              const same = sameCompany(submissions, cik, ticker);
              kept[symbol] = same ? recentList(symbol, cik, submissions, nowMs, readAt) : { readAt, filings: [], unclear: true };
              // The same reply fills the report index, so no company is read twice for it. Another company's list leaves an empty one.
              await cacheSet(INDEX_KEY(symbol), { readAt, cik, ...(same ? reachedIndex(submissions, nowMs) : { filings: [], reach: null }) } satisfies CompanyFilingIndex, KEEP_SECONDS);
              // A list cut inside the index's three years goes on in a further file. The index above stands if that read fails.
              const files = same ? olderFiles(submissions, cik, indexStart(nowMs)) : null;
              if (files?.length) {
                const parts: unknown[] = [];
                for (const file of files) {
                  const answer = await get(olderFileUrl(file));
                  if (!answer.ok) break;
                  parts.push(await answer.json());
                }
                const whole = parts.length === files.length ? joinOlder(submissions, parts) : null;
                if (whole) await cacheSet(INDEX_KEY(symbol), { readAt, cik, ...reachedIndex(whole, nowMs) } satisfies CompanyFilingIndex, KEEP_SECONDS);
              }
            }
          } catch (error) {
            if (error instanceof SecRefused) refused = true;
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      // Another server may have saved its own reads while this pass ran. Keep the newer read of each
      // company, so a slower pass never puts back what a faster one replaced.
      const latest = (await cacheGet<Record<string, CompanyFilings>>(CACHE_KEY)) ?? {};
      for (const [symbol, entry] of Object.entries(latest)) {
        if (!kept[symbol] || Date.parse(entry.readAt) > Date.parse(kept[symbol].readAt)) kept[symbol] = entry;
      }
      await cacheSet(CACHE_KEY, kept, KEEP_SECONDS);
    }
  }

  const start = windowStart(nowMs);
  const amended = SCANNED_NAMES.flatMap(([symbol]) => (kept[symbol]?.amended?.some((filed) => filed > start) ? [symbol] : []));
  const names = new Map(SCANNED_NAMES.map(([symbol, name]) => [symbol, name]));
  const read = SCANNED_NAMES.filter(([symbol]) => kept[symbol]).length;
  // The window is applied again as the page is read, not only when each company was last read (up to
  // twelve hours apart), so the count moves only when SEC's own list does.
  const conflicting: string[] = [];
  const checked = SCANNED_NAMES.flatMap(([symbol]) => {
    const company = checkedCompany(symbol, kept[symbol], nowMs);
    if (company?.conflicting) conflicting.push(symbol);
    return company?.filings ?? [];
  });
  const all = inWindow(checked, nowMs)
    .filter((filing) => names.has(filing.symbol))
    .map((filing) => ({ ...filing, name: names.get(filing.symbol)! }));
  const rows = all.slice(0, MAX_ROWS);
  // ISO times sort as they read, so the first is the oldest.
  const [readAt] = SCANNED_NAMES.flatMap(([symbol]) => (kept[symbol] ? [kept[symbol].readAt] : [])).sort();
  const unclear = SCANNED_NAMES.flatMap(([symbol]) => (kept[symbol]?.unclear ? [symbol] : []));
  const notListed = SCANNED_NAMES.flatMap(([symbol]) => (kept[symbol]?.notListed ? [symbol] : []));
  return { rows, older: all.slice(MAX_ROWS), total: all.length, read, pending: SCANNED_NAMES.length - read, unavailable: read === 0, readAt, ...(unclear.length ? { unclear } : {}), ...(notListed.length ? { notListed } : {}), ...(conflicting.length ? { conflicting } : {}), ...(amended.length ? { amended } : {}) };
}

/**
 * One scanned company's kept filings of the last 30 days, newest first, and when its list was read. It never asks SEC.
 * Null for an unread, unmatched or disputed list. This reader has no way to flag a partial list.
 */
export async function keptFilingsOf(symbol: string, nowMs: number = Date.now()): Promise<{ readAt: string; filings: Omit<LiveFiling, 'name'>[] } | null> {
  const ticker = symbol.toUpperCase();
  if (!SCANNED_NAMES.some(([scanned]) => scanned === ticker)) return null;
  const kept = await cacheGet<Record<string, CompanyFilings>>(CACHE_KEY);
  const company = checkedCompany(ticker, kept?.[ticker], nowMs);
  if (!company || company.unclear || company.notListed || company.conflicting) return null;
  return { readAt: company.readAt, filings: inWindow(company.filings, nowMs) };
}
