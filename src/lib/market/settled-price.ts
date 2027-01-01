/**
 * The price a score is worked out from. The source sends the same close with different far decimals from one read to the
 * next (197.14 and 197.1400006), and a rule that asks "did it rise?" gave ten points for that (PTC, 1 Jan 2027).
 *
 * The scanner does the same sums in workers/stock_scanner/settled_price.py. contracts/level-close-vectors.json holds both to
 * the same answers, so change the two together.
 */

/** Three decimals from 100, four below it: finer than any price these names trade at, and coarser than the source's noise. */
export function settledPrice(price: number): number {
  const scale = price >= 100 ? 1_000 : 10_000;
  return Math.floor(price * scale + 0.5) / scale;
}

/** Two equal closes leave RSI level, but the arithmetic can leave about 0.00000000000002 between the two. */
const LEVEL = 1e-9;

/** A change in an indicator, or exactly 0 when it did not move. */
export const settledChange = (change: number): number => (Math.abs(change) < LEVEL ? 0 : change);
