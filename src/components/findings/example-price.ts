import { lastCloseFigure } from '@/components/radar/OpenedPrice';
import type { RowPrice } from '@/components/radar/useRowCloses';
import { EXAMPLE_CLOSES } from '@/lib/findings/demo-findings';

/** An example's price is its newest made-up close, with no day: it belongs to none. */
export function examplePrice(symbol: string): RowPrice | undefined {
  const figure = EXAMPLE_CLOSES[symbol] ? lastCloseFigure(EXAMPLE_CLOSES[symbol]!) : null;
  if (!figure) return undefined;
  const move = figure.lines[0];
  return { value: figure.value, sub: move?.figure, tone: move?.tone === 'up' || move?.tone === 'down' ? move.tone : 'flat' };
}
