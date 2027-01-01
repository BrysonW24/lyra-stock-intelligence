/** A month and a year are one answer wherever they are printed: the stock page's chart, How it is doing and Portfolio. Made-up figures. */
import { describe, expect, it } from 'vitest';
import { doingOver } from '@/components/tickers/how-it-is-doing';
import { dayBefore, holdingLines } from '@/lib/portfolio-lines';
import { closesMissing, measuredRange, monthsBefore } from '@/lib/price-range';
import type { PortfolioHolding } from '@/types/scanner';

/** Every weekday from 1 Dec 2025 to 31 Dec 2026, with a price that moves each day. */
const dates: string[] = [];
for (let at = Date.parse('2025-12-01T00:00:00Z'); at <= Date.parse('2026-12-31T00:00:00Z'); at += 86_400_000) {
  if (![0, 6].includes(new Date(at).getUTCDay())) dates.push(new Date(at).toISOString().slice(0, 10));
}
const closes = { dates, closes: dates.map((_, place) => 100 + ((place * 37) % 41)), lastDayFinished: true };
const points = dates.map((date, place) => ({ date, value: closes.closes[place]! }));
const held = { symbol: 'NWR', quantity: 1, averagePrice: 100, currentPrice: 110, marketValue: 110, unrealisedPnl: 10, currency: 'USD' } as unknown as PortfolioHolding;

describe('a month and a year', () => {
  it.each([['1M', '2026-11-30'], ['1Y', '2025-12-31']] as const)('%s is the same change in all three, from %s', (span, from) => {
    const read = measuredRange({ currency: 'USD', points }, span);
    if (read.kind !== 'line') throw new Error('not drawn');
    expect(read.points[0]!.date).toBe(from);
    const change = (read.points.at(-1)!.value / read.points[0]!.value - 1) * 100;
    expect(holdingLines([held], { NWR: closes }, null, span)?.lines[0]?.changePct).toBeCloseTo(change, 8);
    expect(Number.parseInt(doingOver(span, 'NWR', closes, '', null)!.figure.replace('\u2212', '-'), 10)).toBe(Math.round(change));
  });

  it('counts a month back one way, at the end of a month and in a leap year', () => {
    for (const day of ['2026-03-31', '2028-03-31', '2026-12-31', '2026-01-15', '2028-02-29', '2026-07-31']) {
      for (const months of [1, 3, 12]) expect(dayBefore(day, { months })).toBe(monthsBefore(day, months));
    }
    expect(dayBefore('2026-03-02', { days: 7 })).toBe('2026-02-23');
  });
});

describe('a week after a gap in the closes', () => {
  const week = (days: string[]) => measuredRange({ currency: 'USD', points: points.filter(({ date }) => days.includes(date)) }, '1W');
  it('is not drawn from a close weeks before it, and is from the last close just before it', () => {
    expect(week(['2026-12-10', '2026-12-31'])).toEqual({ kind: 'too-few' });
    expect(week(['2026-12-23', '2026-12-31'])).toMatchObject({ kind: 'line', points: [{ date: '2026-12-23' }, { date: '2026-12-31' }] });
  });
});

describe('the closes a one-year read is missing', () => {
  const given = points.filter(({ date }) => date >= '2026-01-02');
  it('are the ones from a year back to its first', () => {
    expect(closesMissing(given, points).map(({ date }) => date)).toEqual(['2025-12-31', '2026-01-01']);
  });
  it('are none when nothing is missing, the longer read is too short, or a split came between', () => {
    expect(closesMissing(points, points)).toEqual([]);
    expect(closesMissing(given, given)).toEqual([]);
    expect(closesMissing(given, points.map((point) => ({ ...point, value: point.value * 2 })))).toEqual([]);
  });
});
