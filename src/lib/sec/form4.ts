/**
 * Insider Form 4 trades for one US-listed company, read by the server straight from SEC EDGAR (row 634).
 *
 * The emerging-winners scan stores Form 4 trades only for the names it scores, so most ticker pages had
 * nothing to show. This reads the same record the worker reads (workers/emerging_winner/form4_source.py):
 * the company's filing index, then up to six Form 4 documents filed in the last 90 days. Only private or
 * open-market purchases (P) and sales (S) are trades. Every other code is kept apart, in `other`, and is never
 * counted as buying or selling (./form4-codes.ts). Free, no key, no database. Each company is read at most every
 * six hours (shared cache). SEC asks for a declared User-Agent and at most ten requests a second:
 * requests start at least 150ms apart and a refusal (403 or 429) ends the read. Nothing is guessed: a
 * document that cannot be read is left out and the read says so.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { archiveUrl, secCikMap, secGetter, SecRefused, submissionsUrl, SPACING_MS, type Submissions } from './client';
import { reconcileAccessions } from './filing-accession';
import { isFilingDay } from './filing-index';
import { FORM4_CODES, type Form4Other } from './form4-codes';
import { companyNumber, sameCompany, secTicker } from './identity';

const READ_KEY = (symbol: string) => `sec:form4:v3:${symbol}`;
const READ_KEEP_SECONDS = 6 * 3_600;
const WINDOW_DAYS = 90;
const MAX_DOCS = 6;
/** Amended forms opened to see what they correct. Past this, a form they may correct is held back unread. */
const MAX_AMENDED = 3;

export interface Form4Trade {
  date: string | null;
  side: 'buy' | 'sell';
  shares: number;
  price_usd: number;
  value_usd: number;
}

export interface Form4Filing {
  filed: string;
  url: string;
  read_at: string | null;
  transactions: Form4Trade[];
}

export type Form4Read =
  | {
      status: 'available';
      readAt: string;
      filings: Form4Filing[];
      /** Form 4 filings in the 90-day window, including ones with no qualifying trade. */
      filingsInWindow: number;
      /** Filings not fully checked, including contradictory records, amended forms, unanswered reads and those beyond the cap. */
      notRead: number;
      /** Share lines with any other code, from the filings read. Not trades: nothing adds them to a purchase or a sale. */
      other?: Form4Other[];
    }
  | { status: 'not-us' }
  /** SEC's records do not point to one company for the ticker, so no trades are shown. */
  | { status: 'unclear' }
  | { status: 'unavailable' };

export interface Form4Options {
  nowMs?: number;
  fetchImpl?: typeof fetch;
  spacingMs?: number;
  budgetMs?: number;
}

/** One number from a Form 4 element: `<transactionShares><value>1,200</value></transactionShares>`. */
function numberIn(block: string, tag: string): number | null {
  const inner = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)?.[1];
  if (inner == null) return null;
  const raw = (/<value>([\s\S]*?)<\/value>/.exec(inner)?.[1] ?? inner).replace(/,/g, '').trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function textIn(block: string, tag: string): string | null {
  const inner = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)?.[1];
  if (inner == null) return null;
  return (/<value>([\s\S]*?)<\/value>/.exec(inner)?.[1] ?? inner).trim() || null;
}

/**
 * Pure: the private or open-market purchases and sales in one Form 4 document, the same rule as the worker's
 * parse_form4_xml. Grants, option exercises, tax withholding and gifts are left out; a row with no
 * share count, no price or no acquired/disposed code is left out rather than guessed.
 */
export function parseForm4Trades(xml: string): Form4Trade[] {
  const trades: Form4Trade[] = [];
  for (const match of xml.matchAll(/<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/g)) {
    const block = match[1]!;
    const code = (textIn(block, 'transactionCode') ?? '').toUpperCase();
    if (code !== 'P' && code !== 'S') continue;
    const shares = numberIn(block, 'transactionShares');
    const price = numberIn(block, 'transactionPricePerShare');
    const acquired = (textIn(block, 'transactionAcquiredDisposedCode') ?? '').toUpperCase();
    if (shares == null || shares <= 0 || price == null || price < 0 ||
        !((code === 'P' && acquired === 'A') || (code === 'S' && acquired === 'D'))) continue;
    const value = Math.round(shares * price * 100) / 100;
    if (!Number.isFinite(value)) continue;
    trades.push({
      date: textIn(block, 'transactionDate'),
      side: code === 'P' ? 'buy' : 'sell',
      shares,
      price_usd: price,
      value_usd: value,
    });
  }
  return trades;
}

/**
 * Pure: the share lines of one Form 4 that are neither P nor S, with what is written and nothing worked out. A code
 * SEC does not list is kept as it is written. A share count or direction the form does not give plainly is null.
 */
export function parseForm4Other(xml: string): Omit<Form4Other, 'filed' | 'url'>[] {
  return [...xml.matchAll(/<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/g)].flatMap((match) => {
    const block = match[1]!;
    const code = (textIn(block, 'transactionCode') ?? '').toUpperCase();
    if (code === 'P' || code === 'S' || !/^[A-Z]$/.test(code)) return [];
    const shares = numberIn(block, 'transactionShares');
    const acquired = (textIn(block, 'transactionAcquiredDisposedCode') ?? '').toUpperCase();
    return [{
      date: textIn(block, 'transactionDate'),
      code,
      meaning: Object.hasOwn(FORM4_CODES, code) ? FORM4_CODES[code]! : null,
      direction: acquired === 'A' ? 'in' as const : acquired === 'D' ? 'out' as const : null,
      shares: shares !== null && shares > 0 ? shares : null,
    }];
  });
}

/** Pure: the Form 4 filings in the window, newest first. */
export function form4InWindow(submissions: Submissions, nowMs: number, windowDays = WINDOW_DAYS) {
  return form4Window(submissions, nowMs, windowDays).entries;
}

function form4Window(submissions: Submissions, nowMs: number, windowDays: number) {
  const recent = submissions.filings?.recent;
  const { first, disputed } = reconcileAccessions(submissions);
  const withheld = new Set<string>();
  const end = new Date(nowMs).toISOString().slice(0, 10);
  const start = new Date(nowMs - windowDays * 86_400_000).toISOString().slice(0, 10);
  const out: { accession: string; filed: string; doc: string }[] = [];
  const amended: { accession: string; filed: string; doc: string }[] = [];
  (recent?.form ?? []).forEach((form, index) => {
    const filed = recent?.filingDate?.[index];
    const accession = recent?.accessionNumber?.[index];
    const doc = recent?.primaryDocument?.[index];
    if ((form !== '4' && form !== '4/A') || !isFilingDay(filed) || filed <= start || filed > end || !accession) return;
    // Count a disputed accession once as unchecked, without spending a document slot on it.
    if (disputed.has(accession) || !doc) {
      withheld.add(accession);
      return;
    }
    if (first.get(accession) !== index) return;
    // An amended form can repeat the trades of the form it corrects. Its trades are not added, and it counts as unchecked.
    if (form === '4/A') {
      amended.push({ accession, filed, doc });
      return;
    }
    out.push({ accession, filed, doc });
  });
  const entries = out.sort((a, b) => b.filed.localeCompare(a.filed));
  return { entries, total: entries.length + withheld.size + amended.length, amended, first };
}

/** An archive response must not contradict its submissions row. Reporting owners have their own
 * CIKs. Only the issuer identifies the company. Older documents may omit optional metadata. */
function agreesWithIndex(xml: string, cik: number, period: string | undefined): boolean {
  const issuer = [...xml.matchAll(/<issuerCik\b[^>]*>([^<]*)<\/issuerCik>/g)];
  if (/<issuer(?:Cik)?\b/.test(xml)) {
    const id = issuer[0]?.[1]?.trim() ?? '';
    if (issuer.length !== 1 || !/^\d{1,10}$/.test(id) || Number(id) !== cik) return false;
  }
  const type = textIn(xml, 'documentType');
  const reported = textIn(xml, 'periodOfReport');
  return (!type || type === '4') && (!period || !reported || period === reported);
}

/** Each share trade as the form writes it, whatever its code: what an amended form is compared by. */
function shareLines(xml: string): string[] {
  return [...xml.matchAll(/<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/g)].map(([, block]) => [
    textIn(block!, 'transactionDate'), textIn(block!, 'transactionCode'), textIn(block!, 'transactionAcquiredDisposedCode'),
    numberIn(block!, 'transactionShares'), numberIn(block!, 'transactionPricePerShare'),
  ].join('|'));
}

const ownersIn = (xml: string) => [...xml.matchAll(/<rptOwnerCik\b[^>]*>\s*(\d+)\s*<\/rptOwnerCik>/g)].map(([, cik]) => Number(cik));

/**
 * True when an amended form may correct the trades of this one: the same insider, and a share trade this one does not
 * have. A form that repeats the same trades, or changes only options, corrects nothing shown here.
 */
export function mayCorrect(amendment: string, original: string): boolean {
  const owners = ownersIn(original);
  const amending = ownersIn(amendment);
  if (owners.length && amending.length && !amending.some((owner) => owners.includes(owner))) return false;
  const lines = new Set(shareLines(original));
  return shareLines(amendment).some((line) => !lines.has(line));
}

/** The file with every comment taken out. Taking one out can bring the halves of another together, so it repeats. */
function withoutComments(file: string): string {
  let text = file;
  let before: string;
  do {
    before = text;
    text = text.replace(/<!--[\s\S]*?-->/g, '');
  } while (text !== before);
  return text;
}

/**
 * The last good SEC read for a name, if one is kept, without asking SEC: for a line that names the trades on a
 * closed row. Null when nothing is kept, so the caller says less rather than wait on SEC EDGAR.
 */
export async function keptForm4Read(symbol: string): Promise<Form4Read | null> {
  const ticker = secTicker(symbol);
  if (!ticker) return { status: 'not-us' };
  const kept = await cacheGet<Form4Read>(READ_KEY(ticker));
  return kept && kept.status !== 'unavailable' ? kept : null;
}

export async function readForm4FromSec(symbol: string, options: Form4Options = {}): Promise<Form4Read> {
  const ticker = secTicker(symbol);
  if (!ticker) return { status: 'not-us' };
  const kept = await cacheGet<Form4Read>(READ_KEY(ticker));
  if (kept && kept.status !== 'unavailable') return kept;

  const { nowMs = Date.now(), fetchImpl = fetch, spacingMs = SPACING_MS, budgetMs = 6_000 } = options;
  const { get, budget } = secGetter({ fetchImpl, spacingMs, budgetMs });

  try {
    const ciks = await secCikMap(get);
    if (!ciks) return { status: 'unavailable' };
    const company = companyNumber(ciks, ticker);
    if (company.state === 'two') return { status: 'unclear' };
    if (company.state === 'none') return { status: 'not-us' };
    const { cik } = company;

    const index = await get(submissionsUrl(cik));
    if (!index.ok) return { status: 'unavailable' };
    const submissions = (await index.json()) as Submissions;
    // An index for another company, or one that does not list this ticker, is not this stock's. The answer is
    // kept like a good read, so SEC is not asked again on every view.
    if (!sameCompany(submissions, cik, ticker)) {
      const unclear: Form4Read = { status: 'unclear' };
      await cacheSet(READ_KEY(ticker), unclear, READ_KEEP_SECONDS);
      return unclear;
    }
    const { entries, total, amended, first } = form4Window(submissions, nowMs, WINDOW_DAYS);

    const filings: Form4Filing[] = [];
    const other: Form4Other[] = [];
    let read = 0;
    let refused = false;
    const documents = new Map<string, { filed: string; period: string | undefined; xml: string; whole: boolean }>();
    for (const entry of entries.slice(0, MAX_DOCS)) {
      const url = archiveUrl(cik, entry.accession, entry.doc);
      try {
        const res = await get(url, 'application/xml,text/xml');
        if (!res.ok) continue;
        const xml = withoutComments(await res.text());
        // A comment that never closes leaves the rest of the file in doubt, so it counts as not read.
        if (xml.includes('<!--')) continue;
        const period = submissions.filings?.recent?.reportDate?.[first.get(entry.accession)!];
        if (!agreesWithIndex(xml, cik, period)) continue;
        const parsed = parseForm4Trades(xml);
        // Filing day sets the window. A delayed trade can predate it, but cannot follow the filing.
        const transactions = parsed.filter(({ date }) => date === null || (isFilingDay(date) && date <= entry.filed));
        const whole = transactions.length === parsed.length;
        if (whole) read += 1;
        documents.set(url, { filed: entry.filed, period, xml, whole });
        for (const line of parseForm4Other(xml)) {
          // A day that cannot be right is not shown as one. The line itself is still what the form says.
          const date = isFilingDay(line.date) && line.date <= entry.filed ? line.date : null;
          other.push({ ...line, date, filed: entry.filed, url });
        }
        if (transactions.length) filings.push({ filed: entry.filed, url, read_at: new Date().toISOString(), transactions });
      } catch (error) {
        refused = error instanceof SecRefused;
        if (refused || budget.aborted) break;
      }
    }
    // A trade that was later corrected is not shown as it was first filed. An amended form that cannot be read may correct
    // any form for the same period, so those are held back too.
    const corrected = new Set<string>();
    for (const [position, entry] of amended.sort((a, b) => b.filed.localeCompare(a.filed)).entries()) {
      const period = submissions.filings?.recent?.reportDate?.[first.get(entry.accession)!];
      const same = [...documents].filter(([, form]) => period && form.period === period && form.filed <= entry.filed);
      if (!same.length) continue;
      let xml: string | null = null;
      if (position < MAX_AMENDED && !refused) {
        try {
          const res = await get(archiveUrl(cik, entry.accession, entry.doc), 'application/xml,text/xml');
          const text = res.ok ? withoutComments(await res.text()) : '<!--';
          xml = text.includes('<!--') || !text.includes('</ownershipDocument>') ? null : text;
        } catch (error) {
          refused = error instanceof SecRefused;
        }
      }
      for (const [url, form] of same) if (xml === null || mayCorrect(xml, form.xml)) corrected.add(url);
    }
    for (const url of corrected) if (documents.get(url)!.whole) read -= 1;
    const shown = filings.filter(({ url }) => !corrected.has(url));
    const others = other.filter(({ url }) => !corrected.has(url));

    // Only amended forms in the window: the list was read, so the answer is that they were not checked.
    if (total > amended.length && read === 0 && !filings.length && !corrected.size) return { status: 'unavailable' };
    const result: Form4Read = {
      status: 'available',
      readAt: new Date(nowMs).toISOString(),
      filings: shown,
      filingsInWindow: total,
      notRead: total - read,
      ...(others.length ? { other: others } : {}),
    };
    await cacheSet(READ_KEY(ticker), result, READ_KEEP_SECONDS);
    return result;
  } catch {
    return { status: 'unavailable' };
  }
}
