import { days } from './parse';
import type { PerformancePeriod } from './performance';

type Point = { label: string; value: string; previous?: string };
const printed = (value: number) => Number(value.toFixed(1));

/** Evidence for the narrow question of improving operations, using the same figures and rounding as the history. */
export function performanceEvidence(years: readonly PerformancePeriod[]): {
  supports: Point[]; challenges: Point[]; periodEnd: string; previousEnd: string | null;
} | null {
  const [latest, preceding] = years;
  if (!latest?.filing) return null;
  const gap = preceding ? days(preceding.periodEnd, latest.periodEnd) : 0;
  const prior = preceding?.filing && gap >= 350 && gap <= 380 ? preceding : null;
  const supports: Point[] = [];
  const challenges: Point[] = [];
  const add = (label: string, value: number | null, previous?: number | null) => {
    if (value === null || !Number.isFinite(value) || (previous !== undefined && (previous === null || !Number.isFinite(previous)))) return;
    const base = previous === undefined ? 0 : printed(previous);
    const now = printed(value);
    if (now === base) return;
    const point = { label, value: `${now.toFixed(1)}%`, ...(previous === undefined ? {} : { previous: `${base.toFixed(1)}%` }) };
    (now > base ? supports : challenges).push(point);
  };
  add('Revenue growth from a year earlier', latest.growth);
  if (prior) {
    add('Operating margin', latest.operatingMargin, prior.operatingMargin);
    if (!latest.discontinuedOperations && !prior.discontinuedOperations) add('Cash conversion', latest.cashConversion, prior.cashConversion);
  }
  if ((latest.profit ?? 0) < 0) challenges.push({ label: 'Net income', value: 'Loss in the latest year' });
  if (!latest.discontinuedOperations && (latest.freeCash ?? 0) < 0) challenges.push({ label: 'Free cash flow', value: 'Negative in the latest year' });
  return supports.length || challenges.length ? { supports, challenges, periodEnd: latest.periodEnd, previousEnd: prior?.periodEnd ?? null } : null;
}
