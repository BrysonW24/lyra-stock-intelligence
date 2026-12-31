import { DEFAULT_COST_MODEL } from '@/lib/edge/costs';

// Ten decimal places are kept for original (pre-split) quantities. Use integer
// fractions until the cent is allocated, including negative half cents.
export const SCALE = 10_000_000_000n;
export function fixed(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e12) throw new RangeError('Invalid practice amount');
  return BigInt(value.toFixed(10).replace('.', ''));
}
export function nearest(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('Invalid share quantity');
  const abs = numerator < 0n ? -numerator : numerator;
  const rounded = (2n * abs + denominator) / (2n * denominator);
  return numerator < 0n ? -rounded : rounded;
}

// Dollar notional times a percentage is already expressed in cents.
// Keep price and quantity separate so their product cannot drift across a half cent.
export function practiceCurrencyCost(price: number, changes: boolean, quantity = 1): number {
  if (!changes || !Number.isFinite(price) || price <= 0 || !Number.isFinite(quantity) || quantity <= 0) return 0;
  const cents = nearest(fixed(price) * fixed(quantity) * fixed(DEFAULT_COST_MODEL.fxSpreadPct), SCALE ** 3n);
  return Number(cents) / 100;
}
