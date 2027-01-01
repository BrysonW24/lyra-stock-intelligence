/**
 * Live government-award ingestion from USAspending.gov - the free, KEYLESS federal spending API. This
 * is the continuous-fetch proof for the flagship thesis ("invest early where government + big tech
 * put money"): instead of a hand-curated sample, it pulls real federal contract awards for the
 * narrow small-cap watchlist and normalises them into the GovAward shape the signal-intelligence
 * layer already reasons over.
 *
 * The source is slow (4 to 13 seconds a search on 25 Dec 2026) and there are about 30 companies, so no page
 * can wait for all of them. Each company's last good answer is KEPT with the time it was read, and asked for
 * again after six hours. A page shows what is kept at once and the read goes on behind it. With nothing kept
 * it waits a short, fixed time. Errors are counted apart from successful empty reads and never replace an
 * answer. Research context, never advice.
 */
import { awardIdOf } from '@/lib/award-money';
import { distinctAwards } from '@/lib/award-identity';
import { withRetry } from '@/lib/ai/resilience';
import { cacheGet, cacheSet } from '@/lib/cache';
import { doneWithin } from '@/lib/done-within';
import { getSmallCapCompanies } from '@/lib/world-radar';
import { AWARDS_KEPT_EACH, type GovAward } from '@/lib/gov-awards';

const USASPENDING_ENDPOINT = 'https://api.usaspending.gov/api/v2/search/spending_by_award/';
const USASPENDING_SOURCE = { name: 'USAspending', domain: 'usaspending.gov', url: 'https://www.usaspending.gov/' } as const;

/** Procurement contract award-type codes (definitive/purchase orders). The strongest "govt is buying" signal. */
const CONTRACT_AWARD_TYPES = ['A', 'B', 'C', 'D'] as const;

/** A watchlist recipient: the ticker, the recipient search term, and the theme it feeds. */
export interface WatchlistRecipient {
  symbol: string;
  /** Company name: the search text, and what a row's recipient must match. */
  recipient: string;
  theme: string;
}

/**
 * The NARROW flagship watchlist - the small caps whose emerging-market thesis is most driven by
 * official spend. Derived from the small/micro-cap roster so it stays in lockstep with the universe.
 */
export function usaspendingWatchlist(): WatchlistRecipient[] {
  return getSmallCapCompanies().map((c) => ({ symbol: c.symbol, recipient: c.name, theme: c.theme }));
}

/** The federal feed is denominated in USD. Never relabel an explicitly different unit. */
export interface AwardAmount {
  'Award Amount'?: number;
  Currency?: string;
  'Currency Code'?: string;
}

export function reportedAwardUsd(row: AwardAmount): number | null {
  const amount = row['Award Amount'];
  for (const code of [row.Currency, row['Currency Code']]) {
    if (code !== undefined && (typeof code !== 'string' || code.trim().toUpperCase() !== 'USD')) return null;
  }
  return typeof amount === 'number' && Number.isFinite(amount) ? amount : null;
}

/** The subset of the USAspending `spending_by_award` result row we consume. */
interface UsaspendingRow extends AwardAmount {
  'Award ID'?: string;
  'Recipient Name'?: string;
  'Recipient UEI'?: string;
  'Awarding Agency'?: string;
  'Start Date'?: string;
  'End Date'?: string | null;
  'Description'?: string;
  'Award Type'?: string;
  generated_internal_id?: string;
}

interface UsaspendingResponse {
  results?: UsaspendingRow[];
  page_metadata?: { hasNext?: boolean };
}

/** Injectable fetch so the client is testable against a captured fixture with no network. */
export type FetchImpl = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export interface FetchAwardsOptions {
  fetchImpl?: FetchImpl;
  /** Look-back window in days (default ~2 years - award data is slow-moving). */
  lookbackDays?: number;
  /** Max awards per recipient (default 3, newest/biggest first). */
  limit?: number;
  /** Per-attempt timeout in ms (default 8000). */
  timeoutMs?: number;
  /** The clock time (ms) after which no attempt may run on. */
  until?: number;
  /** Injectable clock for deterministic time_period windows (default Date.now via new Date). */
  now?: Date;
  /** Injectable retry backoff sleep (default real setTimeout) - lets tests run the retry path instantly. */
  retrySleep?: (ms: number) => Promise<void>;
}

/** Format a USD amount as a compact "$1.2B" / "$340M" / "$4.5K" string. */
export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0';
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(1)}B`;
  if (amount >= 1_000_000) return `$${Math.round(amount / 1_000_000)}M`;
  if (amount >= 1_000) return `$${Math.round(amount / 1_000)}K`;
  return `$${Math.round(amount)}`;
}

/** ISO date (YYYY-MM-DD) from a Date, without pulling in a tz library. */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Different businesses registered under a watched company's exact name, by federal recipient ID,
 * where the name test cannot tell them apart. VEPWEWJ7J1L5 is a Virginia laundry and pest-control
 * firm also called "Powell Industries, Inc." (not the switchgear maker, POWL).
 */
export const NAMESAKE_UEIS = new Set(['VEPWEWJ7J1L5']);

/** Words that name a legal form, not a company. */
const LEGAL_WORDS = new Set([
  'THE', 'INC', 'INCORPORATED', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LLC', 'LLP', 'LP', 'LTD', 'LIMITED', 'PLC',
  'HOLDINGS', 'HOLDING', 'GROUP', 'USA', 'US',
]);

function companyName(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .split(' ')
    .filter((word) => word && !LEGAL_WORDS.has(word))
    .join(' ');
}

/**
 * The search is fuzzy, so a row is kept only when its recipient IS the company: "APPLIED DIGITAL
 * SOLUTIONS INC" is not Applied Digital. A subsidiary trading under a longer name is dropped too -
 * a missing award is better than another company's.
 */
export function isSameRecipient(rowName: string, wanted: string): boolean {
  return companyName(rowName) === companyName(wanted);
}

/**
 * Normalise one USAspending award row into a GovAward. Pure and total - a row missing fields yields
 * best-effort defaults, and the ticker is stamped from the watchlist entry that produced the query.
 */
export function normaliseAward(row: UsaspendingRow, entry: WatchlistRecipient): GovAward {
  const awardId = row['Award ID'] || row.generated_internal_id || `${entry.symbol}-unknown`;
  const amount = reportedAwardUsd(row);
  const agency = row['Awarding Agency']?.trim() || 'US Federal (awarding agency n/a)';
  const uei = row['Recipient UEI']?.trim();
  const shortId = row['Award ID']?.trim();
  const recipient = row['Recipient Name']?.trim() || entry.recipient;
  const date = (row['Start Date'] || '').slice(0, 10) || isoDate(new Date(0));
  const endDate = (row['End Date'] || '').slice(0, 10);
  const description = row['Description']?.trim() || `${agency} contract award to ${recipient}.`;
  return {
    id: `usa-${entry.symbol}-${awardId}`.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
    region: 'US',
    kind: 'contract',
    agency,
    recipient,
    ...(uei && shortId && row['Awarding Agency']?.trim()
      ? { recipientAwardKey: JSON.stringify([uei, agency, shortId]) }
      : {}),
    tickers: [entry.symbol],
    theme: entry.theme,
    amount: formatUsd(amount ?? 0),
    amountUsd: amount,
    date,
    ...(/^\d{4}-\d{2}-\d{2}$/.test(endDate) ? { endDate } : {}),
    summary: description.length > 240 ? `${description.slice(0, 237)}...` : description,
    why: `Federal contract naming ${recipient} - official demand is an early, pre-consensus read on the ${entry.theme} thesis.`,
    // The award's own record when USAspending gave its internal id, else the source's front page.
    source: { ...USASPENDING_SOURCE, ...(row.generated_internal_id ? { url: `https://www.usaspending.gov/award/${encodeURIComponent(row.generated_internal_id)}` } : {}) },
  };
}

/**
 * Fetch the top federal CONTRACT awards for one watchlist recipient. Time-bounded + retried on a
 * transient failure; returns [] on a permanent error, an HTTP error, or no results. Never throws.
 */
export async function fetchAwardsForRecipient(entry: WatchlistRecipient, options: FetchAwardsOptions = {}): Promise<GovAward[]> {
  return reconcileRecipients([await readAwardsForRecipient(entry, options)]);
}

/** Counts of returned rows before deduplication and the three-contract limit. */
export interface SearchCounts {
  matched: number;
  excluded: number;
  unpriced: number;
}

interface RecipientPage {
  counts?: SearchCounts;
  /** A reversal may update storage only after an explicit last page. */
  finalPage?: boolean;
  awards: GovAward[];
  /** Original matches when filtering, merging or the display limit would hide evidence. */
  observations?: GovAward[];
}

interface RecipientRead extends RecipientPage {
  succeeded: boolean;
  /** More matches may lie past the page read, so nothing here can be called all of them. */
  truncated?: boolean;
  /** How many contracts a finished search found, where that is more than are kept. */
  found?: number;
  /** How many contracts a finished search returned with nothing committed on their record. They are not listed. */
  empty?: number;
}

async function readAwardsForRecipient(entry: WatchlistRecipient, options: FetchAwardsOptions = {}): Promise<RecipientRead> {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init) as unknown as ReturnType<FetchImpl>);
  const lookbackDays = options.lookbackDays ?? 730;
  const limit = options.limit ?? AWARDS_KEPT_EACH;
  const timeoutMs = options.timeoutMs ?? 8000;
  const now = options.now ?? new Date();
  const start = new Date(now.getTime() - lookbackDays * 86_400_000);

  const body = {
    filters: {
      recipient_search_text: [entry.recipient],
      award_type_codes: [...CONTRACT_AWARD_TYPES],
      time_period: [{ start_date: isoDate(start), end_date: isoDate(now) }],
    },
    fields: ['Award ID', 'Recipient Name', 'Awarding Agency', 'Award Amount', 'Start Date', 'End Date', 'Description', 'Award Type', 'Recipient UEI'],
    page: 1,
    // Over-fetch: other companies' rows are filtered out afterwards.
    limit: Math.max(limit * 20, 60),
    sort: 'Award Amount',
    order: 'desc',
  };

  try {
    const data = await withRetry(
      async () => {
        const left = Math.min(timeoutMs, (options.until ?? Infinity) - Date.now());
        if (left <= 0) throw new Error('usaspending: no time left');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), left);
        try {
          const res = await fetchImpl(USASPENDING_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`usaspending ${res.status}`);
          return (await res.json()) as UsaspendingResponse;
        } finally {
          clearTimeout(timer);
        }
      },
      { policy: { maxAttempts: 3, baseDelayMs: 300, maxDelayMs: 2000 }, ...(options.retrySleep ? { sleep: options.retrySleep } : {}) },
    );
    if (!Array.isArray(data.results)) return { awards: [], succeeded: false };
    if (data.results.some((row) => !row?.['Recipient Name']?.trim())) return { awards: [], succeeded: false };
    const matching = data.results
      .filter((r) => isSameRecipient(r['Recipient Name'] ?? '', entry.recipient))
      .filter((r) => !NAMESAKE_UEIS.has(r['Recipient UEI']?.trim() ?? ''));
    const awards = matching
      .map((r) => normaliseAward(r, entry))
      // An absent amount is not a zero-dollar amendment.
      .filter((award) => award.amountUsd != null);
    // Only positives claim a display slot. A zero may dispute one later, after all
    // recipient searches have supplied the record links needed to disambiguate it.
    const distinct = distinctAwards(awards.filter((a) => (a.amountUsd ?? 0) > 0));
    const selected = distinct.slice(0, limit);
    // Keep the matched page for reconciliation when even one record would be lost.
    const observations = awards.length > selected.length || selected.some((a) => a.amountIssue) ? awards : undefined;
    // Keep the single-page budget. A full page without a final-page flag cannot rule out more matches.
    const morePages = data.page_metadata?.hasNext ?? data.results.length >= body.limit;
    // Keeping the largest few of a list read to its end is a choice, not a gap: it is counted, never called missing.
    // By record, so a nought beside an amount for the same contract is a dispute about it and not one of these.
    const empty = morePages ? 0 : distinctAwards(awards).filter((a) => a.amountUsd != null && a.amountUsd <= 0).length;
    const counts = { matched: matching.length, excluded: data.results.length - matching.length, unpriced: matching.length - awards.length };
    return { awards: selected, observations, counts, succeeded: true, finalPage: data.page_metadata?.hasNext === false, truncated: morePages, ...(!morePages && distinct.length > limit ? { found: distinct.length } : {}), ...(empty ? { empty } : {}) };
  } catch {
    return { awards: [], succeeded: false };
  }
}

/**
 * The recipient cap selects what can be shown. Reconcile the evidence from the fetched
 * pages together first, so a zero cannot disappear or dispute the wrong sibling record.
 */
function reconcileRecipients(pages: readonly (RecipientPage & { readAt?: string })[]): GovAward[] {
  const records = new Set<string>();
  const unlinked = new Map<string, Set<string>>();
  const candidates: GovAward[] = [];
  const retained: GovAward[] = [];
  const scope = (award: GovAward) => award.recipientAwardKey ?? award.id;
  for (const { awards, observations, readAt } of pages) {
    for (const award of awards) {
      // Keep page-local unmatched IDs and older cache entries without their raw observations.
      if (award.amountIssue === 'unverified' || (!observations && award.amountUsd == null)) {
        retained.push(readAt ? { ...award, readAt } : award);
      } else if (award.source.url === USASPENDING_SOURCE.url) {
        const searches = unlinked.get(scope(award)) ?? new Set<string>();
        searches.add(award.tickers[0] ?? '');
        unlinked.set(scope(award), searches);
      } else records.add(award.source.url);
    }
    for (const row of observations ?? awards) candidates.push(readAt ? { ...row, readAt } : row);
  }
  const selected = distinctAwards(candidates, { positiveOnly: true }).filter((award) => {
    // One selected unlinked contract may become ambiguous across searches. Its revisions
    // must not create extra rows, nor let a linked sibling through the original cap.
    const searches = unlinked.get(scope(award));
    if (award.amountIssue === 'unverified') return searches?.delete(award.tickers[0] ?? '') ?? false;
    return records.has(award.source.url) || (!award.splitFromId && searches !== undefined);
  });
  return retained.length ? distinctAwards([...selected, ...retained]) : selected;
}

export interface LiveGovAwards {
  awards: GovAward[];
  fetchedAt: string;
  recipientsQueried: number;
  recipientsSucceeded: number;
  recipientsWithAwards: number;
  /** No answer on record. A successful search with no awards is not missing. */
  missingRecipients?: string[];
  /** A reply arrived but further matches may lie past the page read. */
  truncatedRecipients?: string[];
  /** By ticker, how many contracts a finished search found where only the largest are kept. */
  foundCounts?: Record<string, number>;
  /** By ticker, how many a finished search returned with nothing committed on their record. They are not in `awards`. */
  emptyCounts?: Record<string, number>;
  searchCounts?: Record<string, SearchCounts>;
}

/**
 * Fetch live contract awards across the whole watchlist. Recipients are queried with small bounded
 * concurrency so one slow request cannot stall the batch and the batch cannot fan out unbounded.
 * Never throws - a fully-failed batch just returns an empty award list.
 */
export async function fetchLiveGovAwardsUncached(options: FetchAwardsOptions = {}): Promise<LiveGovAwards> {
  const watchlist = usaspendingWatchlist();
  const now = options.now ?? new Date();
  const pages: RecipientPage[] = [];
  let recipientsWithAwards = 0;
  let recipientsSucceeded = 0;
  const missingRecipients: string[] = [];
  const truncatedRecipients: string[] = [];
  const foundCounts: Record<string, number> = {};
  const emptyCounts: Record<string, number> = {};
  const searchCounts: Record<string, SearchCounts> = {};

  for (let i = 0; i < watchlist.length; i += CONCURRENCY) {
    const batch = watchlist.slice(i, i + CONCURRENCY);
    const results = await Promise.all(batch.map((entry) => readAwardsForRecipient(entry, options)));
    for (const [index, result] of results.entries()) {
      if (result.succeeded) recipientsSucceeded += 1;
      else missingRecipients.push(batch[index]!.symbol);
      if (result.counts) searchCounts[batch[index]!.symbol] = result.counts;
      if (result.truncated) truncatedRecipients.push(batch[index]!.symbol);
      if (result.found) foundCounts[batch[index]!.symbol] = result.found;
      if (result.empty) emptyCounts[batch[index]!.symbol] = result.empty;
      if (result.awards.length > 0) recipientsWithAwards += 1;
      pages.push(result);
    }
  }

  return {
    awards: reconcileRecipients(pages).sort((a, b) => b.date.localeCompare(a.date)),
    fetchedAt: now.toISOString(),
    recipientsQueried: watchlist.length,
    recipientsSucceeded,
    recipientsWithAwards,
    searchCounts,
    ...(missingRecipients.length ? { missingRecipients } : {}),
    ...(truncatedRecipients.length ? { truncatedRecipients } : {}),
    ...(Object.keys(foundCounts).length ? { foundCounts } : {}),
    ...(Object.keys(emptyCounts).length ? { emptyCounts } : {}),
  };
}

/** How long a company's answer counts as fresh. Federal award data is slow-moving. */
const FRESH_MS = 6 * 60 * 60 * 1000;
/** How long a last good answer is kept, to show with its day while the source does not answer. */
const KEEP_SECONDS = 30 * 24 * 60 * 60;
/** One pass over the companies that are due. It outlives the page, inside the route's 60 seconds. */
const PASS_MS = 40_000;
/** One company's turn, its retries included, so four that never answer cannot use up a pass. A good answer has taken 13 seconds. */
const SEARCH_MS = 20_000;
/** How long a reader with nothing kept waits for the first answers. */
const WAIT_MS = 8_000;
/** After a pass nobody answered, how long before kept awards ask again. */
const SILENT_SECONDS = 5 * 60;
const CONCURRENCY = 4;

const KEPT_KEY = 'ingestion:gov-awards:companies:v1';
/** When each company last failed to answer, so it waits behind the ones that have not had a turn since. */
const FAILED_KEY = 'ingestion:gov-awards:failed:v1';

/**
 * Which rules made a kept answer. ADD ONE whenever a company's answer is read, matched, counted or marked
 * differently: every answer older rules made is then asked for again on the next visit, not up to six hours on.
 * Until the new one comes, the old one still shows with its own time.
 */
export const READ_RULES = 3;
// An outage under old rules must not delay the first read after an upgrade.
const SILENT_KEY = `ingestion:gov-awards:silent:v${READ_RULES}`;

/** One company's last good answer. An empty list is an answer too: nothing matched. */
interface CompanyAwards extends RecipientPage {
  readAt: string;
  /** The READ_RULES it was made by. Missing on answers kept before they were numbered. */
  rules?: number;
  /** An answer kept before `found` was counted may be marked for either limit, and stays marked until it is read again. */
  truncated?: boolean;
  found?: number;
  empty?: number;
}
type Kept = Record<string, CompanyAwards>;

/** What is kept, without any company whose own answer is past its time: saving one renews the entry for all of them. */
async function loadKept(): Promise<Kept> {
  const kept = (await cacheGet<Kept>(KEPT_KEY)) ?? {};
  return Object.fromEntries(Object.entries(kept).filter(([, company]) => Date.now() - Date.parse(company.readAt) < KEEP_SECONDS * 1000));
}

/** Longest without a turn first, whatever came of it: a pass can end before the list does, and the next goes on from there. */
async function inTurn(due: WatchlistRecipient[], kept: Kept): Promise<WatchlistRecipient[]> {
  const failed = (await cacheGet<Record<string, string>>(FAILED_KEY)) ?? {};
  const last = ({ symbol }: WatchlistRecipient) => [kept[symbol]?.readAt ?? '', failed[symbol] ?? ''].sort()[1]!;
  return [...due].sort((a, b) => last(a).localeCompare(last(b)));
}

interface Pass {
  kept: Kept;
  finished: Promise<void>;
}

/** One pass at a time in a server: a second reader shares the first one's. */
let running: Pass | null = null;

/** Test seam: forget a pass a test left running. */
export function resetGovAwardsForTests(): void {
  running = null;
}

function startPass(kept: Kept, due: WatchlistRecipient[], options: FetchAwardsOptions): Pass {
  const until = Date.now() + PASS_MS;
  const failed: Record<string, string> = {};
  let answered = 0;
  const worker = async (queue: WatchlistRecipient[]) => {
    for (let entry = queue.shift(); entry && Date.now() < until; entry = queue.shift()) {
      const read = await readAwardsForRecipient(entry, { timeoutMs: SEARCH_MS, ...options, until: Math.min(until, Date.now() + SEARCH_MS) });
      if (!read.succeeded) {
        failed[entry.symbol] = new Date().toISOString();
        continue;
      }
      answered += 1;
      kept[entry.symbol] = {
        readAt: new Date().toISOString(), rules: READ_RULES, counts: read.counts, finalPage: read.finalPage, awards: read.awards, observations: read.observations,
        ...(read.truncated ? { truncated: true } : {}),
        ...(read.found ? { found: read.found } : {}),
        ...(read.empty ? { empty: read.empty } : {}),
      };
    }
  };
  const finished = inTurn(due, kept).then((queue) => Promise.all(Array.from({ length: CONCURRENCY }, () => worker(queue)))).then(async () => {
    if (Object.keys(failed).length > 0) await cacheSet(FAILED_KEY, { ...(await cacheGet<Record<string, string>>(FAILED_KEY)), ...failed }, KEEP_SECONDS);
    if (answered === 0) {
      await cacheSet(SILENT_KEY, true, SILENT_SECONDS);
      return;
    }
    // Another server may have saved its own answers meanwhile: the newer one of each company stays.
    const latest = await loadKept();
    for (const [symbol, entry] of Object.entries(latest)) {
      const local = kept[symbol];
      const rules = entry.rules ?? 0;
      if (!local || rules > (local.rules ?? 0) || (rules === (local.rules ?? 0) && entry.readAt > local.readAt)) {
        kept[symbol] = entry;
      }
    }
    await cacheSet(KEPT_KEY, kept, KEEP_SECONDS);
  });
  return { kept, finished };
}

/**
 * Merge live awards over the curated sample: live awards win, and a sample award is kept only when
 * no live award already covers one of its tickers (so a ticker with real federal data is never
 * shown alongside its illustrative placeholder). Pure and deterministic.
 */
export function mergeAwards(live: GovAward[], sample: GovAward[]): GovAward[] {
  const liveTickers = new Set(live.flatMap((a) => a.tickers));
  const keptSample = sample.filter((a) => a.tickers.length === 0 || !a.tickers.some((t) => liveTickers.has(t)));
  const seen = new Set<string>();
  return [...live, ...keptSample].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

/** 'sample' and 'mixed' are kept for older cached payloads; resolveGovAwards returns only 'live' or 'none'. */
export type GovAwardsProvenance = 'live' | 'sample' | 'mixed' | 'none';

export interface ResolvedGovAwards {
  /** Balances outside the display limit. Only correct existing records, never insert new winners. */
  balanceUpdates?: { url: string; symbol: string; readAt: string; usd: number; text: string }[];
  awards: GovAward[];
  /** 'live' when there are live awards, 'none' when there are none. */
  source: GovAwardsProvenance;
  /** When the company read longest ago was read: every row is at least this fresh. With none read, when it was tried. */
  fetchedAt: string;
  /** When the newest answer was read. Empty when there is none. */
  lastReadAt?: string;
  liveAwardCount: number;
  recipientsQueried: number;
  /** Companies with an answer, kept or new. */
  recipientsSucceeded: number;
  recipientsWithAwards: number;
  /** No answer on record. A successful search with no awards is not missing. */
  missingRecipients?: string[];
  /** A reply arrived but further matches may lie past the page read. */
  truncatedRecipients?: string[];
  /** By ticker, how many contracts a finished search found where only the largest are kept. */
  foundCounts?: Record<string, number>;
  /** By ticker, how many a finished search returned with nothing committed on their record. They are not in `awards`. */
  emptyCounts?: Record<string, number>;
  searchCounts?: Record<string, SearchCounts>;
  readStatus: 'complete' | 'partial' | 'failed';
  /** The source was asked within the last few minutes and answered nothing, so these are the last good answers. */
  sourceSilent?: boolean;
  /** Set while companies are still being read behind this answer: hand it to `after`. Never rejects. */
  rest?: Promise<ResolvedGovAwards>;
}

function shape(live: LiveGovAwards): ResolvedGovAwards {
  const { awards, recipientsSucceeded, recipientsQueried } = live;
  return {
    awards,
    source: awards.length === 0 ? 'none' : 'live',
    fetchedAt: live.fetchedAt,
    liveAwardCount: awards.length,
    recipientsQueried,
    recipientsSucceeded,
    recipientsWithAwards: live.recipientsWithAwards,
    searchCounts: live.searchCounts,
    ...(live.missingRecipients?.length ? { missingRecipients: live.missingRecipients } : {}),
    ...(live.truncatedRecipients?.length ? { truncatedRecipients: live.truncatedRecipients } : {}),
    ...(live.foundCounts && Object.keys(live.foundCounts).length ? { foundCounts: live.foundCounts } : {}),
    ...(live.emptyCounts && Object.keys(live.emptyCounts).length ? { emptyCounts: live.emptyCounts } : {}),
    readStatus: recipientsSucceeded === recipientsQueried && !live.truncatedRecipients?.length ? 'complete' : recipientsSucceeded === 0 ? 'failed' : 'partial',
  };
}

/** What is held now, company by company. */
function fromKept(watchlist: WatchlistRecipient[], kept: Kept): ResolvedGovAwards {
  const held = watchlist.flatMap(({ symbol }) => (kept[symbol] ? [kept[symbol]] : []));
  // ISO times sort as they read.
  const times = held.map((company) => company.readAt).sort();
  const awards = reconcileRecipients(held).sort((a, b) => b.date.localeCompare(a.date));
  const displayed = new Set(awards.map((award) => award.source.url));
  // Another award can displace a saved one even while its balance changes.
  // Require a complete search and a single agreed recipient and amount.
  const balanceUpdates = distinctAwards(held.flatMap((page) =>
    (page.observations ?? page.awards).map((award) => ({ ...award, readAt: page.readAt }))))
    .flatMap((award) => {
      const symbol = award.tickers[0];
      const url = award.source.url;
      const usd = award.amountUsd;
      return symbol && !displayed.has(url) && awardIdOf(url) && !award.amountIssue &&
        usd != null && Number.isFinite(usd) && usd >= 0 && award.readAt &&
        kept[symbol]?.finalPage && kept[symbol]?.rules === READ_RULES
        ? [{ url, symbol, readAt: award.readAt, usd, text: award.amount }] : [];
    });
  return {
    ...shape({
      awards,
      fetchedAt: times[0] ?? new Date().toISOString(),
      recipientsQueried: watchlist.length,
      recipientsSucceeded: held.length,
      searchCounts: Object.fromEntries(watchlist.flatMap(({ symbol }) => {
        const counts = kept[symbol]?.counts;
        return counts ? [[symbol, counts]] : [];
      })),
      missingRecipients: watchlist.filter(({ symbol }) => !kept[symbol]).map(({ symbol }) => symbol),
      truncatedRecipients: watchlist.filter(({ symbol }) => kept[symbol]?.truncated).map(({ symbol }) => symbol),
      foundCounts: Object.fromEntries(watchlist.flatMap(({ symbol }) => (kept[symbol]?.found ? [[symbol, kept[symbol].found]] : []))),
      emptyCounts: Object.fromEntries(watchlist.flatMap(({ symbol }) => (kept[symbol]?.empty ? [[symbol, kept[symbol].empty]] : []))),
      recipientsWithAwards: held.filter((company) => company.awards.length > 0).length,
    }),
    lastReadAt: times[times.length - 1] ?? '',
    ...(balanceUpdates.length ? { balanceUpdates } : {}),
  };
}

/**
 * The one call a route/UI makes: live USAspending awards only. The curated sample names real
 * companies with made-up figures, so it is never returned here, where callers show rows as real
 * (audit V4-059). Awards already kept come back at once; with none kept it waits `waitMs` at most.
 * Whatever is still being read is `rest`. Never throws.
 */
export async function resolveGovAwards(options: FetchAwardsOptions & { waitMs?: number; useCache?: boolean } = {}): Promise<ResolvedGovAwards> {
  const { waitMs = WAIT_MS, useCache = !options.fetchImpl, ...fetchOptions } = options;
  // With an injected fetchImpl (tests) skip what is kept, for determinism, unless the test asks for it.
  if (!useCache) return shape(await fetchLiveGovAwardsUncached(fetchOptions));

  const watchlist = usaspendingWatchlist();
  const kept = running?.kept ?? (await loadKept());
  // Newer rules are left alone: another copy of the app may be a release ahead, and the two must not take turns asking.
  const due = watchlist.filter(({ symbol }) => !kept[symbol] || (kept[symbol].rules ?? 0) < READ_RULES || Date.now() - Date.parse(kept[symbol].readAt) >= FRESH_MS);
  if (due.length === 0) return fromKept(watchlist, kept);

  const holding = watchlist.some(({ symbol }) => kept[symbol]);
  // With nothing kept there is nothing else to show, so Try again always asks.
  // One that never answers beside others read today is a part answer, not a silent source.
  if (holding && !running && (await cacheGet<boolean>(SILENT_KEY))) {
    return { ...fromKept(watchlist, kept), ...(due.some(({ symbol }) => kept[symbol]) ? { sourceSilent: true } : {}) };
  }

  if (!running) {
    const started = startPass(kept, due, fetchOptions);
    running = started;
    void started.finished.finally(() => { if (running === started) running = null; });
  }
  const pass = running;
  if (!holding && (await doneWithin(pass.finished, waitMs))) return fromKept(watchlist, pass.kept);
  return { ...fromKept(watchlist, pass.kept), rest: pass.finished.then(() => fromKept(watchlist, pass.kept)) };
}
