import { z } from 'zod';
import { heldPriceWords } from '@/lib/mark-price';
import { namesBySize } from '@/lib/portfolio-lines';
import { convert, currencyOf, isPriced, onePerName, sharesOfAll, type FxRates } from '@/lib/portfolio-totals';
import { shareBeside } from '@/lib/size-limit';
import type { PortfolioHolding } from '@/types/scanner';

/**
 * What Your money in setup needs of a portfolio to draw the cash beside what is held, and the largest holding beside
 * the most one may be (onboarding-money-v3.html). `parts` has every name once, the largest first, which is the order
 * every page gives a portfolio's colours in.
 */
export const HeldBookSchema = z.object({
  parts: z.array(z.object({ symbol: z.string(), value: z.number(), currency: z.string() })),
  /** The largest name and its share of what is held, in percent. Null where there is nothing to compare it with. */
  largest: z.object({ symbol: z.string(), share: z.number() }).nullable(),
  fx: z.object({ asOf: z.string(), usdPer: z.record(z.string(), z.number()), source: z.string().optional() }).nullable(),
  /** "Prices: Yahoo Finance, Wednesday's close": whose prices the worth is at, and which close. */
  prices: z.string().nullable().optional(),
});
export type HeldBook = z.infer<typeof HeldBookSchema>;

/**
 * Null when there are no holdings, or when any of them has no price or a share count in doubt: a part of a portfolio is
 * never drawn as all of it. The shares are Home's own, so the two never give one holding two sizes.
 */
export function heldBook(holdings: PortfolioHolding[], fx: FxRates | null): HeldBook | null {
  const known = (holding: PortfolioHolding) =>
    isPriced(holding) && holding.marketValue > 0 && !holding.splitCheck && !holding.splitUnclear && !holding.retired && currencyOf(holding) !== 'unknown';
  if (holdings.length === 0 || !holdings.every(known)) return null;
  const named = new Map(onePerName(holdings).map((holding) => [holding.symbol, holding]));
  const audInUsd = fx?.usdPer.AUD;
  const parts = namesBySize(holdings, audInUsd ? 1 / audInUsd : null).flatMap((symbol) => {
    const holding = named.get(symbol);
    return holding ? [{ symbol, value: holding.marketValue, currency: currencyOf(holding) }] : [];
  });
  const [top, next] = onePerName(sharesOfAll(holdings, fx) ?? []).sort((a, b) => b.portfolioWeight - a.portfolioWeight);
  // One name is 100% of what is held by arithmetic, and Lyra does not flag it.
  return { parts, largest: top && next && top.portfolioWeight > 0 ? { symbol: top.symbol, share: top.portfolioWeight } : null, fx, prices: heldPriceWords(holdings, undefined, 'Prices') };
}

export interface HeldAndCash {
  held: number;
  parts: Array<{ symbol: string; value: number }>;
  /** The exchange rate the sums used, or null when they used none. */
  rate: FxRates | null;
}

/** Each holding in the currency the cash is in. Null with no cash typed, or when one of them has no exchange rate. */
export function heldAndCash(book: HeldBook | null, currency: string, cash: number | undefined): HeldAndCash | null {
  if (!book || !currency || !cash || !(cash > 0)) return null;
  const parts: HeldAndCash['parts'] = [];
  for (const part of book.parts) {
    const value = part.currency === currency ? part.value : convert(part.value, part.currency, currency, book.fx);
    if (value === null) return null;
    parts.push({ symbol: part.symbol, value });
  }
  return { held: parts.reduce((sum, { value }) => sum + value, 0), parts, rate: book.parts.some((part) => part.currency !== currency) ? book.fx : null };
}

/** The largest holding's share as it is said beside the reader's limit, and whether it is past it. */
export function largestBeside(share: number, limit: number | undefined): { said: string; past: boolean } {
  const past = limit !== undefined && Number(shareBeside(share, limit)) > limit;
  return { said: past ? shareBeside(share, limit) : String(Math.round(share)), past };
}
