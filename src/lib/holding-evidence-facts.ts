/**
 * The facts behind a check-in's evidence, built from what Lyra already reads: a US company's quarterly and yearly
 * reports at the SEC, its insiders' trades, new US government contracts and daily closes. Pure: each fact is a plain
 * sum with its source and day, and one that cannot be worked out fairly is left out, never guessed.
 */
import { resultsItem, type KeptQuarters } from '@/components/tickers/results-item';
import { usdShort } from '@/components/tickers/what-is-new';
import type { InsiderFilingsRead } from '@/lib/emerging-winner/insider-filings';
import type { EvidenceFact, Subject } from '@/lib/holding-evidence';
import type { NewContractList } from '@/lib/ingestion/new-contracts';
import { localDayIso, noYear, writtenDay } from '@/lib/local-day';
import { companyHealth, DEBT_YEARS } from '@/lib/sec/health';
import type { FundamentalsRow } from '@/lib/sec/read';
import { isAccession } from '@/lib/sec/filing-accession';
import { againstYearEarlier, days, within, YEAR_DAYS, type Quarter, type QuarterFigure } from '@/lib/sec/quarters';

const DAY_MS = 86_400_000;
const daysSince = (day: string, now: Date) => (now.getTime() - Date.parse(day)) / DAY_MS;
/** "19 Nov", with its year when that is not this year's. */
const dayOf = (day: string, now: Date) => (day.slice(0, 4) === localDayIso(now).slice(0, 4) ? noYear(day) : writtenDay(day));
const reportAt = (cik: number, accession: string) =>
  isAccession(accession) ? `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}/${accession}-index.htm` : null;

/** A figure the company has not given again: one that was restated has no fair comparison here. */
const firm = (figure: QuarterFigure | null | undefined): number | null => (figure && !figure.revisions?.length ? figure.value : null);

/** Sales growth on a year earlier for each quarter kept, newest first, as far back as there is no gap. */
function growthRates(quarters: readonly Quarter[]): number[] {
  const rates: number[] = [];
  for (const quarter of [...quarters].reverse()) {
    const before = quarters.filter((other) => within(days(other.periodEnd, quarter.periodEnd), YEAR_DAYS));
    const [now, then] = [firm(quarter.sales), before.length === 1 ? firm(before[0]!.sales) : null];
    if (now === null || then === null || then <= 0) break;
    rates.push(Math.round((now / then - 1) * 100));
  }
  return rates;
}

/** How many quarters running growth moved one way, by at least a point each time. */
function running(rates: readonly number[], way: 1 | -1): number {
  let count = 0;
  while (count + 1 < rates.length && (rates[count]! - rates[count + 1]!) * way >= 1) count += 1;
  return count;
}

const TIMES = ['', '', 'two', 'three'] as const;

/** The newest quarter beside the same one a year earlier, while its report is still the newest news of the company. */
function recentQuarter(kept: KeptQuarters | null, now: Date) {
  // The stock page's own row says when a quarter is too old to be called the latest.
  const pair = kept && againstYearEarlier(kept.quarters, kept.newestEnd);
  const report = pair && (pair.latest.sales ?? pair.latest.netIncome ?? pair.latest.operatingProfit);
  return report && daysSince(report.filed, now) <= 140 ? { ...pair, report } : null;
}

const margin = (quarter: Quarter): number | null => {
  const [made, sold] = [firm(quarter.operatingProfit), firm(quarter.sales)];
  return made !== null && sold !== null && sold > 0 ? Math.round((made / sold) * 100) : null;
};

/** What the newest quarterly report could be asked about: a figure it lacks, or an old report, answers nothing. */
export function quarterSubjects(kept: KeptQuarters | null, now: Date): Subject[] {
  const quarter = recentQuarter(kept, now);
  if (!quarter) return [];
  const { latest, yearEarlier } = quarter;
  const profit = firm(latest.netIncome);
  return [
    ...(resultsItem(kept, [], now) ? ['sales' as const] : []),
    ...(profit !== null && (profit < 0 || firm(yearEarlier.netIncome) !== null) ? ['profit' as const] : []),
    ...(margin(latest) !== null && margin(yearEarlier) !== null ? ['margin' as const] : []),
  ];
}

/** From the newest quarterly report. */
export function quarterFacts(kept: KeptQuarters | null, now: Date): EvidenceFact[] {
  const quarter = recentQuarter(kept, now);
  if (!kept || !quarter) return [];
  const { latest, yearEarlier, report } = quarter;
  const from = { source: `Quarterly results, ${dayOf(report.filed, now)} · company filing`, href: reportAt(kept.cik, report.accession) };
  const facts: EvidenceFact[] = [];

  const sales = resultsItem(kept, [], now);
  if (sales && !sales.title.includes('about the same')) {
    facts.push({ id: 'sales', side: sales.title.startsWith('Sales up') ? 'for' : 'against', subject: 'sales', fact: sales.title, ...from });
  }
  const rates = growthRates(kept.quarters);
  for (const [way, words, which] of [[-1, 'slowed', 'against'], [1, 'picked up', 'for']] as const) {
    const count = Math.min(running(rates, way), TIMES.length - 1);
    // One quarter's change is ordinary. Two or more running is a direction.
    if (count >= 2) {
      facts.push({
        id: 'growth', side: which, subject: 'sales',
        fact: `Sales growth ${words} ${TIMES[count]} quarters running: ${rates.slice(0, count + 1).reverse().map((rate) => `${rate}%`).join(', ')}`,
        ...from,
      });
    }
  }

  const [profit, before] = [firm(latest.netIncome), firm(yearEarlier.netIncome)];
  if (profit !== null && profit < 0) {
    facts.push({ id: 'profit', side: 'against', subject: 'profit', fact: `Lost ${usdShort(-profit)} in the quarter`, ...from });
  } else if (profit !== null && profit > 0 && before !== null && before <= 0) {
    facts.push({ id: 'profit', side: 'for', subject: 'profit', fact: `Made ${usdShort(profit)} in the quarter, after a loss a year earlier`, ...from });
  } else if (profit !== null && before !== null && before > 0) {
    const pct = Math.round((profit / before - 1) * 100);
    if (pct !== 0) facts.push({ id: 'profit', side: pct > 0 ? 'for' : 'against', subject: 'profit', fact: `Profit ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct).toLocaleString('en-US')}% on a year earlier`, ...from });
  }

  const [marginNow, marginThen] = [margin(latest), margin(yearEarlier)];
  if (marginNow !== null && marginThen !== null && marginNow !== marginThen) {
    facts.push({
      id: 'margin', side: marginNow > marginThen ? 'for' : 'against', subject: 'margin',
      fact: `Operating margin ${marginNow > marginThen ? 'up' : 'down'} to ${marginNow}% from ${marginThen}% a year earlier`, ...from,
    });
  }
  return facts;
}

/** The three the quarters do not carry, where the yearly accounts have the figures to answer. */
export const yearSubjects = (row: FundamentalsRow | null): Subject[] =>
  row?.state === 'ok' ? companyHealth(row.figures).checks.flatMap(({ id, result }) => (result !== 'unknown' && (id === 'cash' || id === 'debt' || id === 'shares') ? [id] : [])) : [];

/** From the latest yearly accounts: cash, debt and share count, the three the quarters do not carry. */
export function yearFacts(row: FundamentalsRow | null, now: Date): EvidenceFact[] {
  if (!row || row.state !== 'ok') return [];
  const { figures } = row;
  const result = Object.fromEntries(companyHealth(figures).checks.map((check) => [check.id, check.result]));
  const from = {
    source: `Yearly report, ${dayOf(figures.filed, now)} · company filing`,
    // The company's own list of yearly reports, as the company page links it.
    href: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(row.cik ?? row.symbol)}&type=${encodeURIComponent(figures.form.replace(/\/A$/, ''))}&dateb=&owner=include&count=10`,
  };
  const facts: EvidenceFact[] = [];
  const add = (id: 'cash' | 'debt' | 'shares', pass: string, fail: string) => {
    if (result[id] === 'pass' || result[id] === 'fail') facts.push({ id, side: result[id] === 'pass' ? 'for' : 'against', subject: id, fact: result[id] === 'pass' ? pass : fail, ...from });
  };
  add('cash', 'Brought in more cash than it spent last year', 'Spent more cash than it brought in last year');
  add('debt', 'Can cover its long-term debt', `Long-term debt is more than its cash and ${DEBT_YEARS} years of spare cash`);
  add('shares', 'Share count held steady over the year', `Share count up ${(figures.sharesGrowth ?? 0).toFixed(1)}% in a year`);
  return facts;
}

/** A read older than this says little about the last 90 days. */
const INSIDERS_FRESH_DAYS = 14;

/**
 * The insiders' trades when they were read lately enough to speak for the last 90 days. An old read, or one that found
 * no trade with filings still unread, says nothing: it is "not checked", never "no trades".
 */
export function insidersRead(read: InsiderFilingsRead | null, now: Date) {
  if (read?.status !== 'available' || !(daysSince(read.predictedAt, now) <= INSIDERS_FRESH_DAYS)) return null;
  return read.notRead && !read.filings.some((filing) => filing.transactions.length) ? null : read;
}

/** Open-market trades by the company's own people over 90 days: each side's total, from its newest filing. */
export function insiderFacts(given: InsiderFilingsRead | null, now: Date): EvidenceFact[] {
  const read = insidersRead(given, now);
  if (!read) return [];
  return (['buy', 'sell'] as const).flatMap((which) => {
    const filings = read.filings.filter((filing) => filing.transactions.some((trade) => trade.side === which)).sort((a, b) => b.filed.localeCompare(a.filed));
    const total = filings.flatMap((filing) => filing.transactions).filter((trade) => trade.side === which).reduce((sum, trade) => sum + trade.value_usd, 0);
    const newest = filings[0];
    const worth = usdShort(total);
    if (!newest || !worth) return [];
    return [{
      id: `insiders-${which}`, side: which === 'buy' ? 'for' as const : 'against' as const, subject: 'insiders' as const,
      fact: `Insiders ${which === 'buy' ? 'bought' : 'sold'} ${read.notRead ? 'at least ' : ''}${worth} of shares in 90 days`,
      // Most sales by insiders are set up months before, so a sale is a weaker sign than a purchase.
      source: `Insider filings, newest ${dayOf(newest.filed, now)}${which === 'sell' ? ' · often planned ahead' : ' · SEC'}`,
      href: newest.url,
    }];
  });
}

/** The largest contract the US government signed with the company in the last seven days. */
export function contractFacts(list: NewContractList | null, symbol: string, now: Date): EvidenceFact[] {
  if (list?.status !== 'ok') return [];
  const won = list.contracts.filter((contract) => contract.tickers.includes(symbol)).sort((a, b) => b.amountUsd - a.amountUsd)[0];
  const worth = won && usdShort(won.amountUsd);
  if (!won || !worth) return [];
  return [{ id: 'contract', side: 'for', subject: 'contracts', fact: `Won a ${worth} US government contract`, source: `Contract record, signed ${dayOf(won.awardedOn, now)} · US government`, href: won.sourceUrl }];
}

const AVERAGE_DAYS = 50;
/** Nearer than this to its average, a price is not above or below it in any useful sense. */
const NEAR_PCT = 2;

type Closes = { dates: string[]; closes: number[]; lastDayFinished?: boolean };
/** Finished days only, and null when there are too few to average. */
function averaged(line: Closes | null): Pick<Closes, 'dates' | 'closes'> | null {
  const end = line?.lastDayFinished === false ? -1 : undefined;
  const closes = line?.closes.slice(0, end) ?? [];
  return line && closes.length >= AVERAGE_DAYS ? { closes, dates: line.dates.slice(0, end) } : null;
}
export const trendRead = (line: Closes | null) => averaged(line) !== null;

/** Where the last finished close sits against the average of the last 50. */
export function trendFacts(line: Closes | null, now: Date): EvidenceFact[] {
  const finished = averaged(line);
  if (!finished) return [];
  const { closes, dates } = finished;
  const last = closes[closes.length - 1]!;
  const average = closes.slice(-AVERAGE_DAYS).reduce((sum, close) => sum + close, 0) / AVERAGE_DAYS;
  const pct = Math.round((last / average - 1) * 100);
  if (!Number.isFinite(pct) || Math.abs(pct) < NEAR_PCT) return [];
  return [{
    id: 'trend', side: pct > 0 ? 'for' : 'against', subject: 'trend',
    fact: `Price ${Math.abs(pct)}% ${pct > 0 ? 'above' : 'below'} its ${AVERAGE_DAYS}-day average`,
    source: `Daily closes to ${dayOf(dates[dates.length - 1]!, now)}`,
    href: null,
  }];
}
