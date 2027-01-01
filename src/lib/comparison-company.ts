/**
 * The company figures behind the names on Compare: what the price is for a year of profit, how fast sales grew and what is
 * left of them. All from each company's own SEC filings, as Lyra last kept them: a view of the page never asks SEC.
 */
import { filingMargins } from '@/components/fundamentals/company-figures';
import { figuresAt, readCompanyValues, type CompanyValueRow } from '@/lib/sec/company-value';
import { secTicker } from '@/lib/sec/identity';
import { keptYearly, type CompanyReading } from '@/lib/sec/read';
import { createSupabaseServerClient } from '@/lib/supabase/server';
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
  /** The yearly report those two are from, and the day it was filed (YYYY-MM-DD). */
  report: { form: string; filed: string } | null;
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
      report: figures ? { form: figures.form, filed: figures.filed } : null,
    };
    if (company.loss || company.priceToProfit !== null || company.salesGrowth !== null || company.operatingMargin !== null) companies[symbol] = company;
  }
  return companies;
}

/** The figures that could not be read, as a sentence starts with them. Not the same as none kept. */
export type UnreadFigures = 'P/E' | 'Sales growth and margin' | 'P/E, sales growth and margin';

/**
 * It never throws. The read of profit and shares gives an empty answer when it fails, so an empty one counts as failed, except
 * where there is no database (Solo): nothing is kept there, and asking again would not help.
 */
export async function readComparedCompanies(signals: readonly Priced[], now = new Date()): Promise<{ companies: ComparedCompanies; unread: UnreadFigures | null }> {
  const [values, yearly, stored] = await Promise.all([
    readCompanyValues(),
    keptYearly('', now.getTime()).then(({ all }) => all, () => null),
    createSupabaseServerClient().then((db) => db !== null, () => true),
  ]);
  const noProfits = stored && Object.keys(values).length === 0;
  const unread = noProfits ? (yearly ? 'P/E' : 'P/E, sales growth and margin') : yearly ? null : 'Sales growth and margin';
  return { companies: comparedCompanies(signals, values, yearly ?? {}, now), unread };
}
