/**
 * A fair-value estimate from what Lyra already keeps: the newest yearly figures from each company's SEC filing, its share
 * count, its industry and the prices the page already has. Nothing here asks the SEC.
 *
 * The company figures cache holds annual statements. Recent prices come from the scan; the company's own past also
 * needs split-checked year-end prices from the same daily price source used by Portfolio.
 *
 * The companies it is set beside come from Lyra's own built-in list. A company a reader added is that reader's, so it is
 * never one of them.
 */
import { createHash } from 'node:crypto';
import { tradingCurrency } from '@/lib/fx';
import { FACT_DAYS, type FactsDb } from '@/lib/ingestion/company-facts';
import { readIndustries, type IndustryRow } from '@/lib/ingestion/size-rank';
import { sessionDay } from '@/lib/saved-price-since';
import { keptActions } from '@/lib/market/corporate-actions';
import { keptDailyCloses } from '@/lib/market/daily-closes';
import { localDayIso } from '@/lib/local-day';
import { priceDayOf } from '@/lib/price-as-of';
import { keptRead } from '@/lib/reads/kept-read';
import { dilutedSharesAt, readCompanyValues, type CompanyValueRow } from '@/lib/sec/company-value';
import type { AccountsHistory, YearFigures } from '@/lib/sec/history';
import { SCANNED_NAMES } from '@/lib/sec/names';
import { keptValuation, keptYearly, type CompanyReading } from '@/lib/sec/read';
import type { SignalRow } from '@/types/scanner';
import { fairValueWithPeers, type CompanyInput, type FairValue } from './estimate';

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
  /** False when the split check succeeded but historical closes were unavailable. */
  pastPricesRead?: boolean;
  splitHistoryRead?: boolean;
  /** Every annual filing used for the company's own ranges. */
  historyYears?: YearFigures[];
  cik?: number | null;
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

export interface ValuationHistory {
  accounts: AccountsHistory;
  /** Null when the history did not pass its share-basis check. */
  splits: CompanyInput['splits'] | null;
  prices: CompanyInput['prices'] | null;
}

export interface StoredFigures {
  kept: Kept;
  industries: readonly IndustryRow[];
  values: Record<string, CompanyValueRow>;
  history?: ValuationHistory;
}

/** Works the estimate out from what was read. Pure: `now` is the clock. */
export function viewOf(symbol: string, name: string, { kept, industries, values, history }: StoredFigures, signals: readonly Priced[], now: Date): FairValueView {
  const today = localDayIso(now);
  const marketDay = localDayIso(now, 'America/New_York');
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
          ...(figures.discontinuedOperations ? { discontinuedOperations: true } : {}),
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

  const latest = inputOf(symbol, name, kept.own);
  const report = latest.accounts?.years[0];
  const historyCurrent = Boolean(history && report && history.accounts.years.at(-1)?.periodEnd === report.periodEnd &&
    history.accounts.filed === latest.accounts?.filed && history.accounts.form === latest.accounts?.form);
  const canUseHistory = historyCurrent && history?.splits && latest.prices.dates.length > 0 &&
    (history.accounts.years.at(-1)?.dilutedShares ?? 0) > 0;
  // The scan's own quote stays authoritative. Only closed historical bars before that quote are used.
  const past = canUseHistory ? history.prices?.dates.flatMap((day, i) =>
    day < latest.prices.dates[0]! ? [{ day, close: history.prices!.closes[i]! }] : [],
  ) ?? [] : [];
  const company: CompanyInput = canUseHistory ? {
    ...latest, accounts: history.accounts,
    prices: { dates: [...past.map(({ day }) => day), ...latest.prices.dates], closes: [...past.map(({ close }) => close), ...latest.prices.closes] },
    splits: history.splits!,
  } : latest;
  const others = SCANNED_NAMES.filter(([ticker]) => ticker !== symbol).map(([ticker, called]) => inputOf(ticker, called, kept.all[ticker] ?? null));
  const { value, peers } = fairValueWithPeers(company, others, marketDay);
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
    const year = input.accounts?.years.at(-1);
    return [
      input.symbol, input.cik, input.industry, input.prices.dates.at(-1), input.prices.closes.at(-1), priced.get(input.symbol)?.priceFinal === true,
      input.accounts?.form, input.accounts?.filed, year?.periodEnd, year?.sales, year?.netIncome, year?.freeCash, year?.dilutedShares,
    ];
  });
  const workings = canUseHistory && value.state === 'shown'
    ? [company.accounts, company.splits, value.pastRatios, value.cashFlow, value.cashFlowInputs] : null;
  return {
    basis: createHash('sha256').update(JSON.stringify([value.state === 'shown' ? value.count : value.reason, inputs, workings])).digest('hex').slice(0, 24),
    ...(ends.length ? { peerYears: { from: ends[0]!, to: ends.at(-1)! } } : {}),
    name,
    today,
    value,
    newest: company.accounts?.years.at(-1) ?? null,
    pastKept: Boolean(canUseHistory),
    ...(historyCurrent ? { splitHistoryRead: history?.splits != null } : {}),
    ...(canUseHistory ? { pastPricesRead: Boolean(history.prices), historyYears: history.accounts.years, cik: latest.cik } : {}),
    accountsRead: kept.own !== null,
    industryRead: fresh.has(symbol),
    peersUnread: unread.length,
    quarterShares: !canUseHistory,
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

/** The annual filings and the prices must be on a share basis known through the current quote. */
async function readHistory(symbol: string, kept: CompanyReading | null, signals: readonly Priced[]): Promise<ValuationHistory | undefined> {
  if (!kept?.cik || !kept.figures || kept.figures.bank) return;
  const quote = signals.find((signal) => signal.symbol === symbol && !signal.sample && Number.isFinite(signal.close) && signal.close > 0);
  const quoteDay = quote && priceDayOf(quote);
  if (!quoteDay) return;
  const accounts = await keptValuation(symbol, kept.cik);
  if (!accounts || accounts.years.length < 2 || accounts.filed !== kept.figures.filed || accounts.years.at(-1)?.periodEnd !== kept.figures.periodEnd) return;
  const [actions, prices] = await Promise.all([keptActions(symbol), keptDailyCloses(symbol, '5y')]);
  // A close before the last split can be on the old basis while the historical series is on the new one.
  const lastRead = actions?.splitsReadAt ?? (actions?.source !== 'stored' ? actions?.readAt : undefined);
  const checkedTo = sessionDay(lastRead, symbol);
  const splits = actions && actions.splitsKnown !== false && checkedTo && checkedTo >= quoteDay &&
    actions.splits.every((split) => split.date <= quoteDay) ? actions.splits : null;
  const lastSplit = splits?.at(-1)?.date;
  const matchingPrices = prices && (!lastSplit || (prices.dates.at(-1) ?? '') >= lastSplit) ? prices : null;
  const closed = matchingPrices?.lastDayFinished === false
    ? { dates: matchingPrices.dates.slice(0, -1), closes: matchingPrices.closes.slice(0, -1) }
    : matchingPrices;
  return { accounts, splits, prices: closed };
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
    const code = industries.find((row) => {
      const age = now.getTime() - Date.parse(row.read_at);
      return row.symbol === symbol && row.value?.cik === kept.own?.cik && age >= 0 && age <= FACT_DAYS * DAY_MS;
    })?.value?.sic;
    const operating = typeof code === 'string' && /^\d{3,4}$/.test(code) && Number(code) > 0 && Number(code) < 9900 &&
      (Number(code) < 6000 || Number(code) > 6799);
    const history = operating ? await readHistory(symbol, kept.own, signals).catch(() => undefined) : undefined;
    return viewOf(symbol, name, { kept, industries, values, history }, signals, now);
  } catch {
    return 'unread';
  }
}
