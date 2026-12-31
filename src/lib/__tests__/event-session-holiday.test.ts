import { expect, it } from 'vitest';
import { adjacentSessions, isTradingDayOn, type Exchange } from '@/lib/market-calendar';

// Test-only candidate contract, not a production chart mapper. A date-only
// earnings item has no proven after-close timing and cannot call this function.
function afterCloseSession(day: string, bars: string[], exchange: Exchange): string | null {
  if (!isTradingDayOn(day, exchange)) return null;
  const next = [...new Set(bars)].sort().find((bar) => bar > day);
  return next && adjacentSessions(day, next, exchange) ? next : null;
}

it('uses the next US session after Friday close across the Monday holiday', () => {
  const friday = '2027-01-15';
  expect(isTradingDayOn('2027-01-18', 'US')).toBe(false);
  expect(afterCloseSession(friday, [friday, '2027-01-19'], 'US')).toBe('2027-01-19');
  expect(afterCloseSession(friday, [friday, '2027-01-19'], 'US')).not.toBe('2027-01-18');
});

it('does not slide the marker to Wednesday when Tuesday’s priced bar is absent', () => {
  const friday = '2027-01-15';
  expect(afterCloseSession(friday, [friday, '2027-01-20'], 'US')).toBeNull();
});

it('uses the ASX calendar for an ASX report, not the US holiday', () => {
  const friday = '2027-01-15';
  expect(isTradingDayOn('2027-01-18', 'ASX')).toBe(true);
  expect(afterCloseSession(friday, [friday, '2027-01-18'], 'ASX')).toBe('2027-01-18');
});

it('never places an event whose own exchange date is not a session', () => {
  expect(afterCloseSession('2027-01-18', ['2027-01-19'], 'US')).toBeNull();
});
