/**
 * A fair-value estimate from what Lyra already keeps: the newest yearly figures from each company's SEC filing, its share
 * count, its industry and the prices the page already has. Nothing here asks the SEC, or any other site.
 *
 * One year of figures is kept a company. Its own past needs five and its cash flow four, so neither has a range until more
 * are kept, and `pastKept` lets the screen give that as the reason rather than a short history the company does not have.
 *
 * The companies it is set beside come from Lyra's own built-in list. A company a reader added is that reader's, so it is
 * never one of them.
 */
import { createHash } from 'node:crypto';
import { tradingCurrency } from '@/lib/fx';
import { FACT_DAYS, type FactsDb } from '@/lib/ingestion/company-facts';
import { readIndustries, type IndustryRow } from '@/lib/ingestion/size-rank';
import { localDayIso } from '@/lib/local-day';
import { priceDayOf } from '@/lib/price-as-of';
import { keptRead } from '@/lib/reads/kept-read';
import { dilutedSharesAt, readCompanyValues, type CompanyValueRow } from '@/lib/sec/company-value';
import type { YearFigures } from '@/lib/sec/history';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { keptYearly, type CompanyReading } from '@/lib/sec/read';
import type { SignalRow } from '@/types/scanner';
import { ASSUMPTIONS, fairValueWithPeers, type CompanyInput, type FairValue } from './estimate';

const DAY_MS = 86_400_000;

export interface FairValueView {
  /** A comparison marker for the link to the workings. Static examples have no second read to check. */
  basis?: string;
  /** Annual periods of all peers compared, even the ones outside the five named. */
  peerYears?: { from: string; to: string };
  /** The company's name as the page has it. */
  name: string;
  /** The day it was worked out, YYYY-MM-DD. */
  today: string;
  value: FairValue;
  /** The newest year's figures and the share count they are divided by. */
  newest: YearFigures | null;
  /** False while the years before the newest are not kept: its own past and its cash flow then have no range. */
  pastKept: boolean;
  /** False when its yearly accounts have never been read, which is not the same as there being none. */
  accountsRead: boolean;
  /** False when its line of business has not been read, which is not the same as the SEC naming none. */
  industryRead: boolean;
  /**
   * Built-in companies that may be similar and have not been read: their line of business, their accounts or their share
   * count is not kept. While there are any, a missing range is not proof that there are too few similar companies.
   */
  peersUnread: number;
  /** The share count is the newest quarter's average, not the year's. */
  quarterShares: boolean;
  /** The price is a finished session's close, not one from a session still open. */
  closed: boolean;
  /** The days the prices of the companies beside it are from. Null when there are none. */
  peerPrices: { from: string; to: string; closed: boolean } | null;
}

export type Priced = Pick<SignalRow, 'symbol' | 'close' | 'sample' | 'priceDay' | 'priceFinal'> & Partial<Pick<SignalRow, 'lastUpdated'>>;

export interface Kept {
  own: CompanyReading | null;
  /** Every built-in name's newest reading. */
  all: Record<string, CompanyReading>;
}

export interface StoredFigures {
  kept: Kept;
  industries: readonly IndustryRow[];
  values: Record<string, CompanyValueRow>;
}

/** Works the estimate out from what was read. Pure: `now` is the clock. */
export function viewOf(symbol: string, name: string, { kept, industries, values }: StoredFigures, signals: readonly Priced[], now: Date): FairValueView {
  const today = localDayIso(now);
  const fresh = new Map<string, NonNullable<IndustryRow['value']>>(industries.filter((row) => now.getTime() - Date.parse(row.read_at) <= FACT_DAYS * DAY_MS).map((row) => [row.symbol, row.value ?? {}]));
  const priced = new Map(signals.filter((signal) => !signal.sample && Number.isFinite(signal.close) && signal.close > 0).map((signal) => [signal.symbol.toUpperCase(), signal]));

  const inputOf = (ticker: string, called: string, reading: CompanyReading | null): CompanyInput => {
    const signal = priced.get(ticker);
    const day = signal ? priceDayOf(signal) : null;
    const facts = fresh.get(ticker);
    // A reused ticker must not join the accounts of one issuer to another issuer's industry.
    const differentIssuer = reading?.cik != null && typeof facts?.cik === 'number' && reading.cik !== facts.cik;
    const figures = differentIssuer ? null : reading?.figures ?? null;
    const sales = figures?.revenue ?? null;
    const grossMargin = figures?.grossMargin ?? null;
    return {
      symbol: ticker,
      name: called,
      cik: typeof facts?.cik === 'number' ? facts.cik : (reading?.cik ?? null),
      industry: typeof facts?.sic === 'string' ? facts.sic : null,
      accounts: figures && {
        years: [{
          periodEnd: figures.periodEnd,
          sales,
          grossProfit: sales !== null && grossMargin !== null ? (sales * grossMargin) / 100 : null,
          netIncome: figures.netIncome,
          freeCash: figures.freeCashFlow,
          // Not kept. Only the cash-flow range uses it, and that has none yet.
          stockPay: null,
          // Already in today's shares, so no split is applied to it again.
          dilutedShares: signal ? dilutedSharesAt(signal.close, values[ticker], now.getTime()) : null,
          sharesFiled: figures.filed,
        }],
        filed: figures.filed,
        form: figures.form,
        cash: figures.cash,
        // What is kept leaves out the part due within a year, so it is not all that is owed.
        debt: null,
      },
      prices: signal && day ? { dates: [day], closes: [signal.close] } : { dates: [], closes: [] },
      splits: [],
    };
  };

  const company = inputOf(symbol, name, kept.own);
  const others = SCANNED_NAMES.filter(([ticker]) => ticker !== symbol).map(([ticker, called]) => inputOf(ticker, called, kept.all[ticker] ?? null));
  const { value, peers } = fairValueWithPeers(company, others, today);
  // A peer was admitted only with a usable price from this same map.
  const beside = peers.map((peer) => priced.get(peer.symbol)!);
  const unread = others.filter((other) => {
    if (!fresh.has(other.symbol)) return true;
    if (other.industry === null || other.industry !== company.industry || other.cik === company.cik) return false;
    return !kept.all[other.symbol] || !values[other.symbol];
  });
  const days = beside.map((signal) => priceDayOf(signal)!).sort();
  const ends = peers.map((peer) => peer.periodEnd).sort();
  // React shares a read within a page only. The next request can get different daily prices, hourly
  // fallbacks or filings. Include *all* admitted peers, not just those named or setting a quartile.
  // Project only the public inputs that set the comparison. A later read of identical figures, a
  // different order of rows or a change to another ticker must not report a changed estimate.
  const admitted = new Set(peers.map((peer) => peer.symbol));
  const inputs = [company, ...others.filter((other) => admitted.has(other.symbol))].map((input) => {
    const year = input.accounts?.years[0];
    return [
      input.symbol, input.cik, input.industry, input.prices.dates[0], input.prices.closes[0], priced.get(input.symbol)?.priceFinal === true,
      input.accounts?.form, input.accounts?.filed, year?.periodEnd, year?.sales, year?.netIncome, year?.freeCash, year?.dilutedShares,
    ];
  });
  return {
    basis: createHash('sha256').update(JSON.stringify([value.state === 'shown' ? value.count : value.reason, inputs])).digest('hex').slice(0, 24),
    ...(ends.length ? { peerYears: { from: ends[0]!, to: ends.at(-1)! } } : {}),
    name,
    today,
    value,
    newest: company.accounts?.years.at(-1) ?? null,
    pastKept: (company.accounts?.years.length ?? 0) > ASSUMPTIONS.growthYears,
    accountsRead: kept.own !== null,
    industryRead: fresh.has(symbol),
    peersUnread: unread.length,
    quarterShares: true,
    closed: priced.get(symbol)?.priceFinal === true,
    peerPrices: days.length ? { from: days[0]!, to: days.at(-1)!, closed: beside.every((signal) => signal.priceFinal === true) } : null,
  };
}

const NOTHING: StoredFigures = { kept: { own: null, all: {} }, industries: [], values: {} };

export type FairValueFailure = 'unread' | 'accounts_unread' | 'industries_unread' | 'shares_unread';

/** Retry only a failed source, once. A successful read with a missing company is a real answer. */
async function readStored<T>(read: () => Promise<T | null>): Promise<T | null> {
  // This request alone. Never mix a prior answer with the current prices.
  const source = keptRead<T>({ freshMs: 0, keep: () => false });
  const answer = await source.ask(async () => {
    const value = await read();
    if (value === null) throw new Error('Stored figures unavailable');
    return value;
  });
  return answer.status === 'new' ? answer.value : null;
}

/** A share not listed in the US is answered with no read. A failed read names the source, never the raw error. */
export async function readFairValue(db: FactsDb | null, rawSymbol: string, name: string, signals: readonly Priced[], now = new Date()): Promise<FairValueView | FairValueFailure> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (tradingCurrency(symbol) !== 'USD') return viewOf(symbol, name, NOTHING, [], now);
  if (!db) return 'unread';
  try {
    const [kept, industries, values] = await Promise.all([
      readStored(() => keptYearly(symbol)),
      readStored(() => readIndustries(db)),
      readStored(async () => {
        // The share-count reader returns an empty object when the table could not be read.
        const rows = await readCompanyValues();
        return Object.keys(rows).length ? rows : null;
      }),
    ]);
    if (!kept) return 'accounts_unread';
    if (!industries) return 'industries_unread';
    if (!values) return 'shares_unread';
    return viewOf(symbol, name, { kept, industries, values }, signals, now);
  } catch {
    return 'unread';
  }
}
