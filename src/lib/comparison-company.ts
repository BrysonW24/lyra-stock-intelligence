/**
 * The company figures behind the names on Compare: what the price is for a year of profit, how fast sales grew and what is
 * left of them. All from each company's own SEC filings, as Lyra last kept them: a view of the page never asks SEC.
 */
import { filingMargins } from '@/components/fundamentals/company-figures';
import { figuresAt, readCompanyValues, type CompanyValueRow } from '@/lib/sec/company-value';
import { secTicker } from '@/lib/sec/identity';
import { keptYearly, type CompanyReading } from '@/lib/sec/read';
import type { SignalRow } from '@/types/scanner';

export interface ComparedCompany {
  /** Price over the last four quarters of profit. Null when it is not known, and for a loss. */
  priceToProfit: number | null;
  /** True when the last four quarters came to no profit, so there is no such figure to know. */
  loss: boolean;
  /** Percent, for the latest full year, which ends on `yearTo` (YYYY-MM-DD). */
  salesGrowth: number | null;
  operatingMargin: number | null;
  yearTo: string | null;
}

export type ComparedCompanies = Record<string, ComparedCompany>;

type Priced = Pick<SignalRow, 'symbol' | 'close' | 'sample'>;

/** One entry a name with any figure to give. A made-up row has none. */
export function comparedCompanies(signals: readonly Priced[], values: Record<string, CompanyValueRow>, yearly: Record<string, CompanyReading>, now: Date): ComparedCompanies {
  const companies: ComparedCompanies = {};
  for (const { symbol, close, sample } of signals) {
    if (sample) continue;
    const price = close > 0 ? figuresAt(close, values[symbol], now.getTime()).pricePerDollarOfProfit : null;
    const reading = yearly[secTicker(symbol) ?? ''];
    const figures = reading && !reading.unclear ? reading.figures : null;
    const company: ComparedCompany = {
      priceToProfit: price?.value ?? null,
      loss: price?.reason === 'loss',
      salesGrowth: figures?.revenueGrowth ?? null,
      operatingMargin: figures ? filingMargins({ figures }).operating : null,
      yearTo: figures?.periodEnd ?? null,
    };
    if (company.loss || company.priceToProfit !== null || company.salesGrowth !== null || company.operatingMargin !== null) companies[symbol] = company;
  }
  return companies;
}

/** It never throws. `yearlyFailed` when sales growth and margin could not be read, which is not the same as none kept. */
export async function readComparedCompanies(signals: readonly Priced[], now = new Date()): Promise<{ companies: ComparedCompanies; yearlyFailed: boolean }> {
  const [values, yearly] = await Promise.all([readCompanyValues(), keptYearly('', now.getTime()).then(({ all }) => all, () => null)]);
  return { companies: comparedCompanies(signals, values, yearly ?? {}, now), yearlyFailed: yearly === null };
}
