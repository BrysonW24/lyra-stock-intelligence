import type { FactsDb } from '@/lib/ingestion/company-facts';
import { readIndustries } from '@/lib/ingestion/size-rank';
import { industryGroup } from '@/lib/market/against-industry';
import { stillListed } from '@/lib/market/against-industry-read';
import { industryPrice, type IndustryPrice } from '@/lib/market/industry-price';
import { priceDayOf } from '@/lib/price-as-of';
import type { CompanyValueRow } from '@/lib/sec/company-value';
import type { SignalRow, TickerSetting } from '@/types/scanner';

/** The industry beside one company's price, `none` when SEC gives no industry for it, or `failed` when a read did not come back. It never throws. */
export async function readIndustryPrice(db: FactsDb | null, symbol: string, tickers: readonly TickerSetting[], signals: readonly SignalRow[], values: Record<string, CompanyValueRow>, now: Date): Promise<IndustryPrice | 'none' | 'failed'> {
  try {
    const industries = db ? await readIndustries(db) : null;
    if (!industries) return 'failed';
    const listed = await stillListed(tickers, signals);
    const group = industryGroup(symbol, listed.tickers, listed.signals, industries, now);
    if (!group) return 'none';
    const prices = new Map(listed.signals.filter((signal) => !signal.sample).map((signal) => [signal.symbol, { close: signal.close, day: priceDayOf(signal) }]));
    return industryPrice(group, prices, values, now);
  } catch {
    return 'failed';
  }
}
