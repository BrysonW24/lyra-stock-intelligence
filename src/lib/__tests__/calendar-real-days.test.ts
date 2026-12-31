import { expect, it } from 'vitest';
import { adjacentSessions, isTradingDayOn } from '@/lib/market-calendar';

it('rejects a rolled date on either side of a pair of sessions', () => {
  expect(isTradingDayOn('2027-02-29', 'US')).toBe(false);
  expect(adjacentSessions('2027-02-26', '2027-02-29', 'US')).toBe(false);
  expect(adjacentSessions('2027-02-29', '2027-03-02', 'US')).toBe(false);
  expect(adjacentSessions('2027-02-26', '2027-03-01', 'US')).toBe(true);
  expect(adjacentSessions('2028-02-28', '2028-02-29', 'US')).toBe(true);
});
