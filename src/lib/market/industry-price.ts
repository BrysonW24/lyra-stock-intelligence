/**
 * What a company's price is for a year of its profit, set beside the other companies in its industry. Pure.
 *
 * Every figure is the same one: today's price on the profit and shares in the company's own SEC filings
 * (src/lib/sec/company-value.ts). The group is the one the industry page uses (./against-industry): SEC's own code, among
 * the US companies Lyra scans, the stock itself not in it, and two share classes counted once.
 *
 * A company with no figure is left out and counted under its reason, never as nought. Under five with a figure there is no
 * middle, the same limit as the industry page.
 */
import { percentile } from '@/lib/fair-value/estimate';
import { MIN_PEERS } from '@/lib/ingestion/company-facts';
import type { IndustryGroup } from '@/lib/market/against-industry';
import { figuresAt, type CompanyValueRow, type ProfitFigure } from '@/lib/sec/company-value';

/** Companies left out of the middle, by why. `missing` is every reason that is not a loss or an old report, no price included. */
export interface LeftOut {
  loss: number;
  old: number;
  missing: number;
}

export interface IndustryPrice {
  /** SEC's own words for the industry. */
  industry: string;
  /** The others with a figure, this company not among them. */
  others: number;
  leftOut: LeftOut;
  /** Null when under five of the others have a figure. `low` to `high` holds the middle half of them. */
  spread: { middle: number; low: number; high: number } | null;
}

function whyNot(figures: ReadonlyArray<ProfitFigure | null>): keyof LeftOut {
  const reasons = figures.map((figure) => figure?.reason);
  return reasons.includes('loss') ? 'loss' : reasons.includes('old_report') ? 'old' : 'missing';
}

/** `prices` holds today's price in US dollars for each name that has one. */
export function industryPrice({ industry, peers }: IndustryGroup, prices: ReadonlyMap<string, number>, values: Record<string, CompanyValueRow>, now: Date): IndustryPrice {
  const leftOut: LeftOut = { loss: 0, old: 0, missing: 0 };
  const known: number[] = [];
  for (const listings of peers) {
    const figures = listings.map((name) => {
      const price = prices.get(name);
      return price !== undefined && price > 0 ? figuresAt(price, values[name], now.getTime()).pricePerDollarOfProfit : null;
    });
    const figure = figures.find((each) => each !== null && each.value !== null);
    if (figure?.value != null) known.push(figure.value);
    else leftOut[whyNot(figures)] += 1;
  }
  return {
    industry,
    others: known.length,
    leftOut,
    spread: known.length >= MIN_PEERS ? { middle: percentile(known, 0.5), low: percentile(known, 0.25), high: percentile(known, 0.75) } : null,
  };
}
