/** The figures Government contracts prints, worked out from the contracts it lists - pure. */
import { awardDate } from '@/components/simple/award-text';
import { distinctAwards } from '@/lib/award-identity';
import { monthWords } from '@/lib/goal-chart';
import type { AwardMoney } from '@/lib/award-money';
import type { GovAward } from '@/lib/gov-awards';
import { noYear } from '@/lib/local-day';

const DAY_MS = 86_400_000;
const dayAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Only an actual USAspending result can name a company beside a dollar amount. */
export function isLiveAward(award: Pick<GovAward, 'id'>): boolean {
  return award.id.startsWith('usa-');
}

/** One contract's amount, in the words its company's total uses, so a company with one contract never shows two amounts. */
export function amountWithCode(award: GovAward): string {
  if (award.amountIssue) return award.amount;
  if (award.amountUsd === null) return 'Not reported';
  if (award.amountUsd !== undefined) return usd(award.amountUsd);
  // Older six-hour cache entries only carry the feed's own short words.
  const amount = award.amount.trim();
  if (amount.startsWith('$')) return `${award.region === 'AU' ? 'A' : 'US'}${amount}`;
  return amount;
}

/** Its dollars, for ordering and adding up. Older six-hour cache entries only carry the compact string. */
export function dollars(award: GovAward): number {
  if (award.amountUsd !== undefined) return award.amountUsd ?? -Infinity;
  const match = award.amount.replaceAll(',', '').match(/^(?:US)?\$([\d.]+)([KMB]?)$/i);
  if (!match) return -Infinity;
  const scale: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
  return Number(match[1]) * (scale[match[2].toUpperCase()] ?? 1);
}

/** Several contracts added up. One with no amount adds nothing, and null is a sum with no amount in it at all. */
export function totalOf(awards: GovAward[]): number | null {
  const known = distinctAwards(awards).map(dollars).filter(Number.isFinite);
  return known.length ? known.reduce((sum, amount) => sum + amount, 0) : null;
}

const UNITS = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const;

/** "US$5.3M", "US$42M", "US$314K", "US$500": one place under ten million or billion, where a whole number would hide too much. */
export function usd(amount: number): string {
  const size = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  // A real small obligation must not read as zero after whole-dollar rounding.
  if (size > 0 && size < 0.5) return amount < 0 ? 'Under US$1 reversed' : 'Under US$1';
  // A unit starts where the one below it would print as 1,000.
  const unit = UNITS.find(([scale]) => size >= scale * 0.9995);
  if (!unit) return `${sign}US$${Math.round(size)}`;
  const of = size / unit[0];
  return `${sign}US$${of < 9.95 && unit[1] !== 'K' ? of.toFixed(1) : Math.round(of)}${unit[1]}`;
}

/** The day its work starts (YYYY-MM-DD), or null: 1970 is the ingest's missing-date sentinel. */
export function startDay(award: Pick<GovAward, 'date'>): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(award.date) && award.date !== '1970-01-01' ? award.date : null;
}

/** USAspending gives the day work starts, not the day it was signed, so every date says so. */
export function startWords(award: Pick<GovAward, 'date'>): string {
  const day = startDay(award);
  return day ? `Work from ${awardDate(day)}` : 'Start date unavailable';
}

/**
 * What every amount from the USAspending search is. Checked on 31 Dec 2026 against 15 awards' own records: it was the
 * money committed so far (`total_obligation`) every time, and in 7 of them the contract could be worth more.
 */
export const AMOUNT_TYPE = 'Reported award amount';
export const AMOUNT_MEANS = 'money committed so far';

/** The type, and what it means where every award shown is a US one: no other country's records were checked. */
export function amountSays(awards: Pick<GovAward, 'region'>[], after = ''): string {
  return awards.length && awards.every((award) => award.region === 'US') ? `${AMOUNT_TYPE}${after}: ${AMOUNT_MEANS}` : `${AMOUNT_TYPE}${after}`;
}

/** The day its work is due to end, or null where the record gives none that can follow its start. */
export function endWords(award: Pick<GovAward, 'date' | 'endDate'>): string | null {
  const start = startDay(award);
  if (!award.endDate || (start && award.endDate < start)) return null;
  return awardDate(award.endDate);
}

/** The rows every opened contract's record fills, by name, so they can be drawn before it is read. */
export const MONEY_ROWS = ['Could be worth, with every option', 'Payments on the record', 'Record last changed'] as const;

/**
 * The rows an opened contract's own record adds. Its payments are named as the record's, because it does not hold every
 * one: the two 2019 contracts checked on 31 Dec 2026 give none before mid-2021. Its committed amount is given again only where it has moved since the
 * list was read. A figure the record leaves out is said to be missing, never shown as nought.
 */
export function moneyRows(money: AwardMoney, listed: string): [name: string, value: string][] {
  const committed = money.committedUsd === null ? '' : usd(money.committedUsd);
  const values = [
    money.ceilingUsd === null ? 'Not clear on the record' : usd(money.ceilingUsd),
    money.paidUsd === null ? 'Not given' : usd(money.paidUsd),
    (money.changedOn && awardDate(money.changedOn)) || 'Not given',
  ];
  return [
    ...MONEY_ROWS.map((name, at): [string, string] => [name, values[at]!]),
    ...(committed && committed !== listed ? [['Committed, on the record now', committed] as [string, string]] : []),
  ];
}

export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-AU')} ${count === 1 ? one : many}`;
}

/** One company's contracts, the largest first. */
export interface Winner {
  symbol: string;
  awards: GovAward[];
  total: number | null;
  /** The theme its largest contract feeds. */
  theme: string;
  /** How many contracts a finished search found, where that is more than are listed. */
  found?: number;
  /** How many more a finished search returned with nothing committed on their record. */
  empty?: number;
}

/** "3 contracts", or "3 largest of 48 contracts" where the search found more than are listed. */
export function contractsSaid({ awards, found }: Pick<Winner, 'awards' | 'found'>): string {
  return found && found > awards.length ? `${awards.length} largest of ${countOf(found, 'contract')}` : countOf(awards.length, 'contract');
}

/** Each company the contracts name by ticker, the largest total first. */
export function winnersOf(awards: GovAward[]): Winner[] {
  const by = new Map<string, GovAward[]>();
  for (const award of distinctAwards(awards)) {
    const symbol = award.tickers[0];
    if (symbol) by.set(symbol, [...(by.get(symbol) ?? []), award]);
  }
  return [...by]
    .map(([symbol, own]) => {
      const largest = [...own].sort((a, b) => dollars(b) - dollars(a));
      return { symbol, awards: largest, total: totalOf(own), theme: largest[0]!.theme };
    })
    .sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity) || a.symbol.localeCompare(b.symbol));
}

/** How many companies the contracts went to, counting one Lyra has no ticker for by its own name. */
export function companiesIn(awards: GovAward[]): number {
  return new Set(awards.map((award) => award.tickers[0] ?? award.recipient)).size;
}

/** The line the dots sit on: from the first day work starts to the day the records were read, or past it for work still to start. */
export interface ContractLine {
  dots: { name: string; at: number }[];
  ticks: { text: string; at: number }[];
  /** For a screen reader. */
  said: string;
}

/** Under this many days the ends would name one month twice, so they name days. */
const SHORT_LINE = 90;
/** One contract that starts on the day it was read still needs a line to sit on. */
const LEAST_LINE = 30;

export function contractLine(awards: GovAward[], readAt?: string): ContractLine | null {
  const days = awards
    .map((award) => ({ name: award.tickers[0] ?? award.recipient, day: startDay(award) }))
    .filter((one): one is { name: string; day: string } => one.day !== null)
    .sort((a, b) => a.day.localeCompare(b.day));
  if (days.length === 0) return null;
  const read = readAt && !Number.isNaN(Date.parse(readAt)) ? readAt.slice(0, 10) : '';
  const newest = days[days.length - 1]!.day;
  const to = Date.parse(read > newest ? read : newest);
  const from = Math.min(Date.parse(days[0]!.day), to - LEAST_LINE * DAY_MS);
  const inDays = (to - from) / DAY_MS < SHORT_LINE;
  const words = (ms: number) => (inDays ? noYear(dayAt(ms)) : monthWords(dayAt(ms)));
  return {
    dots: days.map(({ name, day }) => ({ name, at: (Date.parse(day) - from) / (to - from) })),
    ticks: [{ text: words(from), at: 0 }, { text: words((from + to) / 2), at: 0.5 }, { text: words(to), at: 1 }],
    said: `${countOf(days.length, 'contract')} by the day work starts: ${days.map(({ name, day }) => `${name} ${awardDate(day)}`).join(', ')}`,
  };
}

/** A company's sales for its last full year, from its own filed accounts. */
export interface YearSales {
  usd: number;
  /** The year's last day, YYYY-MM-DD. */
  yearTo: string;
}

/** Whether the record gives work lasting more than a year. Such an award is not one year of sales, whatever its size. */
export function overAYear(award: Pick<GovAward, 'date' | 'endDate'>): boolean {
  const from = Date.parse(`${award.date}T00:00:00Z`);
  const to = Date.parse(`${award.endDate ?? ''}T00:00:00Z`);
  return Number.isFinite(from) && Number.isFinite(to) && to - from > 366 * 86_400_000;
}

/** Whether the record gives both days of its work. Without them its period cannot be stated, so nothing is set against it. */
export function periodKnown(award: Pick<GovAward, 'date' | 'endDate'>): boolean {
  return startDay(award) !== null && endWords(award) !== null;
}

/** Whether none of its work falls in the year the sales cover, so the two are not of one time. Not judged without both days. */
export function outsideSalesYear(award: Pick<GovAward, 'date' | 'endDate'>, sales: Pick<YearSales, 'yearTo'>): boolean {
  const start = startDay(award);
  const yearEnds = Date.parse(`${sales.yearTo}T00:00:00Z`);
  if (!start || !award.endDate || !periodKnown(award) || !Number.isFinite(yearEnds)) return false;
  const yearStarts = new Date(yearEnds);
  yearStarts.setUTCFullYear(yearStarts.getUTCFullYear() - 1);
  return start > sales.yearTo || award.endDate <= yearStarts.toISOString().slice(0, 10);
}

/** "2% of US$223M", and how much of the bar that fills. Null with no sales to set it against, or sales of another time. */
export function againstSales(award: GovAward, sales: YearSales | undefined): { words: string; share: number } | null {
  if (!periodKnown(award) || overAYear(award) || (sales && outsideSalesYear(award, sales))) return null;
  const amount = dollars(award);
  if (!sales || !(sales.usd > 0) || !(amount > 0) || !Number.isFinite(amount)) return null;
  const share = amount / sales.usd;
  return { words: `${share < 0.01 ? 'Under 1' : Math.round(share * 100).toLocaleString('en-AU')}% of ${usd(sales.usd)}`, share };
}
