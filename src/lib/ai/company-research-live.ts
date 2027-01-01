/** Optional sources for a company question: stored rows, and SEC's own accounts (kept for a day). No market or model calls here. */
import { writtenDay } from '@/lib/local-day';
import { readNewRows } from '@/components/tickers/read-new';
import { isReport, newestFirst } from '@/lib/ai/news-lines';
import { asksSinceResults, sinceResultsLine } from '@/lib/ai/since-results';
import { getTickerFundamentals, type FundamentalsRead } from '@/lib/fundamentals-live';
import { readNewContracts, type NewContractList } from '@/lib/ingestion/new-contracts';
import { getIntelligenceLive, type IntelligenceDataset } from '@/lib/intelligence-live';
import { readCompanyNews, withCompanyNews } from '@/lib/news/company-news';
import { getInsiderFilingsKept, type InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import { getPriceContext } from '@/lib/price-context-live';
import { MIN_OTHERS, priceLines, type PriceContext } from '@/lib/price-context';
import { companyHealth, DEBT_YEARS, healthWords, type CompanyHealth, type HealthResult } from '@/lib/sec/health';
import type { AnnualFigures } from '@/lib/sec/parse';
import { readSecCompany, type FundamentalsRow } from '@/lib/sec/read';
import { keptFilingIndex, type CompanyFilingIndex } from '@/lib/sec/filings-live';
import { archiveUrl } from '@/lib/sec/client';
import { otherForm4Lines, type Form4Other } from '@/lib/sec/form4-codes';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { insiderLine } from '@/lib/ticker-more';
import { currentAnnualFiling, FILING_DATES_UNVERIFIED, knownDay, sourceText, usdInWords, type ResearchLine, type CompanyResearch } from './company-research';

export { usdInWords };

const DAY = 86_400_000;

/** `over` says which period the change covers: a filed year and the last 12 months can both be "year on year". */
function changeIn(what: string, pct: number, over = 'year on year') {
  if (pct === 0) return `${what} ${what === 'Sales' ? 'were' : 'was'} flat ${over}.`;
  const amount = Math.abs(pct) < 0.01 ? 'less than 0.01' : Number(Math.abs(pct).toFixed(2));
  return `${what} ${pct > 0 ? 'rose' : 'fell'} ${amount}% ${over}.`;
}

/** Keep the counterpoint in the same year as the sales change, even when a newer snapshot is available. */
function annualChange(figures: AnnualFigures, health: CompanyHealth): ResearchLine['business'] {
  const { periodEnd, filed, revenueGrowth, netIncome, freeCashFlow } = figures;
  if (revenueGrowth === null || !Number.isFinite(revenueGrowth)) return;
  const profit = netIncome !== null && Number.isFinite(netIncome) ? netIncome : null;
  const cash = freeCashFlow !== null && Number.isFinite(freeCashFlow) ? freeCashFlow : null;
  const context = profit !== null && profit < 0 ? 'The business made a loss after expenses.'
    : cash !== null && cash < 0 ? 'Cash from operations fell short of spending on long-term assets.'
    : profit !== null && profit === 0 ? 'The business broke even after expenses.'
    : revenueGrowth <= 0 && profit !== null && profit > 0 ? 'The business still made a profit after expenses.'
    : health.checks.some((c) => c.id === 'debt' && c.result === 'fail') ? `Long-term debt exceeded cash on hand plus ${DEBT_YEARS} years of that year's free cash flow.`
    : health.checks.some((c) => c.id === 'shares' && c.result === 'fail') ? 'The share count grew, so each share represents a smaller slice of the business.'
    : cash !== null && cash > 0 ? 'The business had cash left after spending on long-term assets.'
    : 'Sales alone cannot tell you how much the business kept after expenses.';
  return {
    change: changeIn('Sales', revenueGrowth, `in the year to ${writtenDay(periodEnd)}, against the year before`), context,
    source: `SEC annual accounts, year to ${writtenDay(periodEnd)}, filed ${writtenDay(filed)}`,
  };
}

/** Use the existing multiple and its comparison set. Do not call the whole scan a group of industry peers. */
function valuationComparison(price: PriceContext, now: number): ResearchLine['comparison'] {
  const { source, asOf, othersAsOf, others, value, middle, measure } = price;
  const origin = sourceText(source, 60);
  if (!origin || !asOf || !othersAsOf || !Number.isInteger(others) || others < MIN_OTHERS ||
      ![value, middle].every((n) => Number.isFinite(n) && n >= 0.05) ||
      ![asOf, othersAsOf.from, othersAsOf.to].every((day) => knownDay(day, now)) || othersAsOf.from > othersAsOf.to) return;
  const dates = othersAsOf.from === othersAsOf.to ? writtenDay(othersAsOf.to) : writtenDay(othersAsOf.from) + ' to ' + writtenDay(othersAsOf.to);
  const times = (n: number) => n.toFixed(n >= 100 ? 0 : 1);
  return {
    text: `The price was ${times(value)} times annual ${measure}.`,
    others: `The middle of ${others} other scanned companies was ${times(middle)} times.`,
    source: `${origin}, stored ${writtenDay(asOf)}.`,
    othersSource: `Others stored ${dates}`,
  };
}

function fromWeek(value: string, now: number) {
  const age = now - Date.parse(value);
  return age >= 0 && age <= 7 * DAY;
}

function original(href?: string) {
  if (!href || href.length > 2048) return;
  try {
    const url = new URL(href);
    if (url.protocol === 'https:' && !url.username && !url.password && url.pathname !== '/') return url.href;
  } catch { return; }
}

/** What the company page shows of the business itself, so Ask can answer from the same facts. */
export interface CompanyFacts {
  accounts?: FundamentalsRow | null;
  price?: PriceContext | null;
  insiders?: InsiderFilingsRead | null;
  filingIndex?: CompanyFilingIndex | null;
}

const ANSWER: Record<HealthResult, string> = { pass: 'yes', fail: 'no', unknown: 'not in the filing' };
/**
 * Why the health checks are missing, in the words the company page uses (`CompanyHealth`). Without this a read that was
 * late or failed looked to the model like a company with no accounts, and it said Lyra held none.
 */
export const NO_ACCOUNTS: Record<'none' | 'pending' | 'failed' | 'unclear', string> = {
  none: 'SEC has no recent US-dollar annual accounts for this company, so its health is not checked.',
  unclear: "The SEC's records do not point to one company for this ticker, so its health is not checked.",
  pending: 'Lyra was still reading them from SEC EDGAR when this was answered, so the health checks are missing, not empty.',
  failed: 'SEC EDGAR did not answer just now, so the health checks are missing, not empty.',
};
/** "In the last 90 days" is counted from the read, so an old read is left out. */
const INSIDER_DAYS = 14;
const INSIDER_TITLE = 'SEC insider filings, read ';

/** A transaction detail needs an original SEC document for the issuer, not a search page. */
function filingLink(href: string | undefined, cik?: number) {
  const link = original(href);
  const match = link?.match(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/([1-9]\d{0,9})\/\d{18}\/[a-zA-Z0-9._-]+\.xml$/);
  if (!match || (cik !== undefined && Number(match[1]) !== cik)) return;
  return link;
}

/** Describe up to three individual trades from the linked filing. A scan date is not a trade date. */
function filingDetails(filing: Extract<InsiderFilingsRead, { status: 'available' }>['filings'][number], read: number) {
  if (!knownDay(filing.filed, read) || read - Date.parse(filing.filed) >= 90 * DAY) return [];
  return filing.transactions.flatMap(({ date, side, shares, price_usd: price, value_usd: value }) => {
    if (!date || !knownDay(date, read) || date > filing.filed || (side !== 'buy' && side !== 'sell')) return [];
    if (![shares, price, value].every(Number.isFinite) || shares <= 0 || price < 0 || value < 0
      || Math.abs(shares * price - value) > 0.01) return [];
    const quantity = shares.toLocaleString('en-US', { maximumFractionDigits: 8 });
    const total = value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return [`Reported ${side === 'buy' ? 'purchase' : 'sale'} on ${date}, filed ${filing.filed}: ${quantity} ${shares === 1 ? 'share' : 'shares'} for US$${total}.`];
  }).slice(0, 3);
}

/** The most lines on grants, exercises and the like one answer is given. */
const OTHER_LINES = 4;

/**
 * A grant, an option exercise or shares withheld for tax, named as what it is and never as a purchase or a sale. Only
 * from this company's own SEC filings in the 90 days, newest first, a line for each kind on each filing day.
 */
function otherDetails(other: readonly Form4Other[], read: number, cik: number | undefined): { lines: string[]; url?: string } {
  if (cik === undefined) return { lines: [] };
  const own = other
    .filter(({ filed, url }) => knownDay(filed, read) && read - Date.parse(filed) < 90 * DAY && filingLink(url, cik))
    .sort((a, b) => b.filed.localeCompare(a.filed));
  const lines = [...new Set(own.map(({ filed }) => filed))].flatMap((day) =>
    otherForm4Lines(own.filter(({ filed }) => filed === day)).map((line) => `Not a purchase or a sale, filed ${day}: ${line}.`));
  const left = lines.length - OTHER_LINES;
  return {
    lines: left > 0 ? [...lines.slice(0, OTHER_LINES), `Lyra left out ${left} older ${left === 1 ? 'line' : 'lines'} like these.`] : lines,
    url: own[0]?.url,
  };
}

/** A question about shares an insider was given, or gave up, rather than bought or sold. */
const ASKS_OTHER_CODES = /\b(?:grant(?:s|ed)?|(?:stock|share|equity) awards?|vest(?:s|ed|ing)?|exercis(?:e|es|ed|ing)|gift(?:s|ed)?|withheld|(?:stock|share|employee) options?)\b/i;
const NOT_KEPT = ['This read keeps purchases and sales only.', 'It does not hold grants, option exercises, gifts or shares withheld for tax, so it cannot say whether there were any.'];
/** Form 4 lists options and other rights in a second table, which neither read opens (./sec/form4.ts, form4_source.py). Readers see this line too, so it is a fact, never an order to the model. */
const SHARES_ONLY = 'Lyra reads the share table of each Form 4, not the table of options and other rights, so an option grant may be missing and Lyra cannot say there was none.';

/** What the read cannot say of grants and the like, whoever read it, so a question about one is never told there was none. */
function sayNotKept(lines: ResearchLine[], insiders: CompanyFacts['insiders'], question: string): ResearchLine[] {
  if (insiders?.status !== 'available' || !ASKS_OTHER_CODES.test(question)) return lines;
  const older = insiders.otherNotKept ?? 0;
  const said = insiders.origin === 'scan' && !insiders.other
    ? NOT_KEPT
    : [
      ...(older > 0 ? [`Lyra read ${older} of these filings before it kept grants, option exercises, gifts and shares withheld for tax, so there may be more of them.`] : []),
      SHARES_ONLY,
    ];
  return lines.map((line) => (line.title.startsWith(INSIDER_TITLE) ? { ...line, more: [...(line.more ?? []), ...said] } : line));
}

function annualMargins({ marginFiling, periodEnd, filed, grossMargin, operatingMargin }: AnnualFigures) {
  if (!marginFiling || !/^\d{10}-\d{2}-\d{6}$/.test(marginFiling.accession) ||
      marginFiling.periodEnd !== periodEnd || marginFiling.filed !== filed) return [];
  const labels = [
    ['gross', marginFiling.gross, grossMargin],
    ['operating', marginFiling.operating, operatingMargin],
  ] as const;
  return labels.flatMap(([name, verified, value]) =>
    typeof value === 'number' && Number.isFinite(value) && value === verified
      ? [`Annual ${name} margin ${Number(value.toFixed(2))}% for year to ${periodEnd}, filed ${filed} (SEC annual accounts).`]
      : []);
}

export function companyLines(symbol: string, now: number, { accounts, price, insiders, filingIndex }: CompanyFacts): ResearchLine[] {
  const lines: ResearchLine[] = [];
  if (accounts && accounts.symbol === symbol && accounts.state !== 'ok') {
    lines.push({ title: 'SEC annual accounts', detail: NO_ACCOUNTS[accounts.state] });
  } else if (accounts?.state === 'ok' && accounts.symbol === symbol && !currentAnnualFiling(accounts.figures, now)) {
    lines.push({ title: 'SEC annual accounts', detail: FILING_DATES_UNVERIFIED });
  } else if (accounts?.state === 'ok' && accounts.symbol === symbol) {
    const { revenue, periodEnd, filed } = accounts.figures;
    const health = companyHealth(accounts.figures);
    const business = annualChange(accounts.figures, health);
    lines.push({
      title: 'SEC annual accounts, year to ' + accounts.figures.periodEnd,
      detail: healthWords(health) + '.',
      more: [
        ...(revenue !== null && Number.isFinite(revenue) && revenue >= 0
          ? [`Annual revenue US$${revenue.toLocaleString('en-US')} for year to ${periodEnd}, filed ${filed} (SEC annual accounts).`]
          : []),
        ...annualMargins(accounts.figures),
        ...health.checks.map((check) => check.name + ': ' + ANSWER[check.result] + '.'),
        ...(business ? [business.change] : []),
      ],
      business,
      ...(accounts.cik ? { url: (() => {
        const proof = accounts.figures.marginFiling;
        const report = filingIndex?.cik === accounts.cik && proof && annualMargins(accounts.figures).length > 0
          ? filingIndex.filings.find((item) => item.accession === proof.accession &&
              item.filed === proof.filed && item.period === proof.periodEnd && item.form === accounts.figures.form &&
              (item.form === '10-K' || item.form === '10-K/A') &&
              /^[a-zA-Z0-9._-]+$/.test(item.doc))
          : undefined;
        return report ? archiveUrl(accounts.cik!, report.accession, report.doc)
          : 'https://www.sec.gov/edgar/browse/?CIK=' + accounts.cik;
      })() } : {}),
    });
  }
  if (price) {
    const [detail, ...more] = priceLines(price);
    // Where this name's own figures came from and the day they were stored, as every other line says of itself.
    const from = [sourceText(price.source, 60), price.asOf && /^\d{4}-\d\d-\d\d$/.test(price.asOf) ? price.asOf : null].filter(Boolean).join(', ');
    lines.push({ title: 'Price against other scanned names' + (from ? ', ' + from : ''), detail: detail!, more, comparison: valuationComparison(price, now) });
  }
  if (insiders?.status === 'available') {
    const age = now - Date.parse(insiders.predictedAt);
    if (age >= 0 && age <= INSIDER_DAYS * DAY) {
      // The newest filing that carries a trade, so the count can be checked at SEC. The company page lists every one.
      const newest = [...insiders.filings].sort((a, b) => b.filed.localeCompare(a.filed)).find((filing) => filing.transactions.length > 0);
      const cik = accounts?.state === 'ok' && accounts.symbol === symbol ? accounts.cik : undefined;
      if (newest && !cik) return lines;
      const read = Date.parse(insiders.predictedAt);
      // One misattributed or future filing also invalidates the aggregate trade count.
      // The accession prefix can identify the reporting person. Compare only the issuer directory.
      if (insiders.filings.some((filing) => !knownDay(filing.filed, read)
        || (cik !== undefined && filingLink(filing.url) && !filingLink(filing.url, cik)))) return lines;
      // Without a verified issuer CIK, a syntactically valid archive URL could belong to another company.
      const tradeUrl = cik !== undefined ? filingLink(newest?.url, cik) : undefined;
      const other = otherDetails(insiders.other ?? [], read, cik);
      const more = [...(newest && tradeUrl ? filingDetails(newest, read) : []), ...other.lines];
      const url = newest ? tradeUrl : other.url;
      lines.push({ title: INSIDER_TITLE + new Date(insiders.predictedAt).toISOString().slice(0, 10), detail: insiderLine(insiders) + '.', ...(more.length ? { more } : {}), ...(url ? { url } : {}) });
    }
  }
  return lines;
}

export function storedLines(symbol: string, now: number, news?: Pick<IntelligenceDataset, 'source' | 'feed'>, company?: FundamentalsRead, awards?: NewContractList): ResearchLine[] {
  const lines: ResearchLine[] = [];
  if (company?.status === 'ok' && company.fundamentals.symbol === symbol) {
    const f = company.fundamentals;
    const age = now - Date.parse(f.snapshotDate);
    const name = sourceText(f.source?.name, 60);
    const provider = name === 'Finnhub company profile and metrics' ? 'Finnhub' : name;
    // Finnhub's growth is the last 12 months against the 12 before. Another source's period is not known, so none is claimed.
    const last12 = provider?.startsWith('Finnhub') === true;
    // The answer check reads 'growth year on year N%' back out of this line, so the period goes after the figure.
    const over = last12 ? ' over the last 12 months' : '';
    const metrics = [['Revenue growth year on year', f.revenueGrowthPct, over], ['EPS growth year on year', f.epsGrowthPct, over], ['Operating margin', f.operatingMarginPct, '']] as const;
    const figures = metrics.flatMap(([label, n, period]) => Number.isFinite(n) ? [label + ' ' + Number(n!.toFixed(2)) + '%' + period] : []);
    if (figures.length && knownDay(f.snapshotDate, now) && age >= 0 && age <= 120 * DAY) {
      const source = (provider ?? 'Provider unknown') + ', stored ' + writtenDay(f.snapshotDate);
      const title = provider ? `${provider} snapshot, ${f.snapshotDate}` : `Company snapshot, ${f.snapshotDate} (provider unknown)`;
      const business = f.revenueGrowthPct !== null && Number.isFinite(f.revenueGrowthPct) ? {
        change: changeIn('Sales', f.revenueGrowthPct, last12 ? 'over the last 12 months, against the 12 before' : undefined),
        context: f.epsGrowthPct !== null && Number.isFinite(f.epsGrowthPct)
          ? changeIn('Earnings per share', f.epsGrowthPct, last12 ? 'over the same 12 months' : undefined)
          : 'Sales alone cannot tell you how much the business kept after expenses.',
        source,
      } : undefined;
      if (Number.isFinite(f.operatingMarginPct)) figures.push('The snapshot does not establish the annual filing margin');
      if (last12 && [f.revenueGrowthPct, f.epsGrowthPct].some((n) => Number.isFinite(n))) figures.push('Growth here is the last 12 months against the 12 before, not a filed year');
      lines.push({ title, detail: figures.join('. ') + '.', from: 'Growth and margin: ' + source, business });
    }
  }
  const contract = awards?.status === 'ok' && awards.contracts.find((c) =>
    c.tickers.includes(symbol) && fromWeek(c.awardedOn, now) && sourceText(c.agency, 110) &&
    /^\d{4}-\d\d-\d\d$/.test(c.awardedOn) && Number.isFinite(c.amountUsd) && c.amountUsd > 0 &&
    original(c.sourceUrl) && /(^|\.)usaspending\.gov$/.test(new URL(c.sourceUrl).hostname));
  const words = contract ? usdInWords(contract.amountUsd) : null;
  if (contract) lines.push({
    title: 'USAspending, ' + contract.awardedOn,
    detail: contract.agency + ' contract for US$' + contract.amountUsd.toLocaleString('en-US') + (words ? ' (' + words + ')' : '') + '. Award value is separate from revenue.',
    url: original(contract.sourceUrl),
  });
  const item = news?.source === 'live' && news.feed
    .filter((story) => story.tickers.includes(symbol) && fromWeek(story.publishedAt, now) && original(story.sourceUrl)
      && sourceText(story.headline, 220) && sourceText(story.sourceName, 72) && isReport(story))
    .sort(newestFirst)[0];
  if (item) lines.push({
    title: sourceText(item.sourceName, 72)! + ', ' + new Date(item.publishedAt).toISOString().slice(0, 10) + ' UTC',
    detail: sourceText(item.headline, 220)!,
    url: original(item.sourceUrl),
  });
  return lines;
}

/** A slow table must not cost the reader their answer or the other sources. `late` is what a read that ran out of time gives. */
export async function bounded<T, L = undefined>(read: () => Promise<T>, late?: L): Promise<T | L | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([read(), new Promise<L | undefined>((resolve) => { timer = setTimeout(() => resolve(late), 1200); })]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

export async function addStoredResearch(entries: CompanyResearch[], now: Date, question = ''): Promise<CompanyResearch[]> {
  if (!entries.length) return [];
  const sinceResults = asksSinceResults(question);
  const [shared, own, contracts, companies, facts, filingIndexes, dated] = await Promise.all([
    bounded(getIntelligenceLive),
    // The shared read holds only the newest stories of every company, so a quieter one is read by its own name too.
    Promise.all(entries.map(({ symbol }) => bounded(() => readCompanyNews(symbol)))),
    bounded(async () => {
      const db = await createSupabaseServerClient();
      return db ? readNewContracts(db, now, 50) : undefined;
    }),
    Promise.all(entries.map(({ symbol }) => bounded(() => getTickerFundamentals(symbol)))),
    Promise.all(entries.map(async ({ symbol }): Promise<CompanyFacts> => {
      // A first read of a company's accounts can take longer than an answer may wait: it is kept for the next one.
      // Not back in time, or a read that broke, is said as such. A name Lyra does not scan comes back null at once and gets no line.
      const missing = (state: 'pending' | 'failed'): FundamentalsRow => ({ symbol, name: symbol, state });
      const readAccounts = async () => { try { return await readSecCompany(symbol); } catch { return missing('failed'); } };
      const [accounts, price, insiders] = await Promise.all([
        bounded(readAccounts, missing('pending')), bounded(() => getPriceContext(symbol)), bounded(() => getInsiderFilingsKept(symbol)),
      ]);
      return { accounts, price, insiders };
    })),
    Promise.all(entries.map(({ symbol }) => bounded(() => keptFilingIndex(symbol)))),
    // The rows its page shows under What is new, read only when the question is about them.
    Promise.all(entries.map(({ symbol }) => (sinceResults ? bounded(() => readNewRows(symbol)) : undefined))),
  ]);
  const newsOf = (symbol: string, index: number) => {
    const { news: feed, newsSource: source } = withCompanyNews(symbol, shared ?? null, own[index] ?? null);
    return { feed, source };
  };
  return entries.map(({ symbol, companyName, lines }, index) => ({
    symbol, ...(companyName ? { companyName } : {}), lines: [...(sinceResults ? [sinceResultsLine(dated[index])] : []), ...lines, ...sayNotKept(companyLines(symbol, now.getTime(), { ...facts[index]!, filingIndex: filingIndexes[index] }), facts[index]!.insiders, question), ...storedLines(symbol, now.getTime(), newsOf(symbol, index), companies[index], contracts)],
  }));
}
