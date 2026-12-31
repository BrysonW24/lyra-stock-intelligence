import { listedWeight, sharesOfAll, type FxRates, type ListedWeight } from '@/lib/portfolio-totals';
import type { PortfolioHolding } from '@/types/scanner';

/**
 * How much of what the reader holds is in one name, its lots together, by Portfolio's own shares: of everything held
 * when the exchange rate is known, else of what they hold in that currency. 'unknown' when it is held and its share
 * cannot be worked out (no price, or a split still unread); null when it is not held.
 */
export function yourShare(holdings: readonly PortfolioHolding[], symbol: string, fx: FxRates | null): ListedWeight | 'unknown' | null {
  const name = symbol.toUpperCase();
  const ownLots = (list: readonly PortfolioHolding[]) => list.filter((holding) => holding.symbol.toUpperCase() === name && holding.retired !== true);
  const lots = ownLots(holdings);
  if (lots.length === 0) return null;
  const ofAll = sharesOfAll([...holdings], fx);
  // Of everything held, a lot's share within its own currency no longer applies.
  return listedWeight(ofAll ? ownLots(ofAll).map((lot) => ({ ...lot, currencyWeight: undefined })) : lots) ?? 'unknown';
}
