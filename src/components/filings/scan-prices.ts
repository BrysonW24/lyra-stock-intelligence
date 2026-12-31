import type { RowPrice } from '@/components/radar/useRowCloses';
import { rowMove } from '@/components/radar/words';
import { priceText, type TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';

/** Each company's price and the day's move from the scan, as printed. An example's made-up price never sits beside a real filing. */
export function scanPrices(signals: readonly SignalRow[], mode: TickerPageMode): Record<string, RowPrice> {
  const prices: Record<string, RowPrice> = {};
  for (const signal of signals) {
    if (signal.sample || !Number.isFinite(signal.close) || signal.close <= 0) continue;
    const move = rowMove(signal, mode);
    prices[signal.symbol] = { value: priceText(signal, mode), sub: move?.text, tone: move?.tone ?? 'flat' };
  }
  return prices;
}
