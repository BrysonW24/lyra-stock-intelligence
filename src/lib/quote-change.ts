import { formatSignedPercent } from '@/lib/format';

/** A session move as both the goal and the practice ticket show and compare it.
 * The scan divides before subtracting and the daily feed subtracts first. Remove
 * floating-point noise at half tenths (80 to 81 can read 1.2499999999999956).
 * Keep the original percentages for calculations. */
export function quoteChange(pct: number | null | undefined) {
  if (pct == null || !Number.isFinite(pct)) return null;
  const stable = Number(pct.toFixed(10));
  if (Math.abs(stable) < 0.05) return { text: '0.0%', tone: 'flat' } as const;
  return { text: formatSignedPercent(stable), tone: stable > 0 ? 'up' : 'down' } as const;
}
