import { expect, it } from 'vitest';
import { localDayIso } from '@/lib/local-day';
import { adjacentSessions, isTradingDayOn } from '@/lib/market-calendar';

it('keeps a US after-close instant on Monday across the spring DST weekend', () => {
  const event = new Date('2027-03-16T00:30:00Z');
  expect(localDayIso(event, 'America/New_York')).toBe('2027-03-15');
  expect(isTradingDayOn('2027-03-14', 'US')).toBe(false);
  expect(adjacentSessions('2027-03-12', '2027-03-15', 'US')).toBe(true);
  // The UTC day (Tuesday) must not replace the exchange-local Monday.
});

it('keeps an Australian session on Tuesday after the autumn DST weekend', () => {
  const event = new Date('2027-04-05T23:30:00Z');
  expect(localDayIso(event, 'Australia/Sydney')).toBe('2027-04-06');
  expect(isTradingDayOn('2027-04-04', 'ASX')).toBe(false);
  expect(isTradingDayOn('2027-04-06', 'ASX')).toBe(true);
  // The UTC day (Monday) must not replace the exchange-local Tuesday.
});

it('does not treat the same UTC date as the same session in both exchanges', () => {
  const instant = new Date('2027-04-05T23:30:00Z');
  expect(localDayIso(instant, 'America/New_York')).toBe('2027-04-05');
  expect(localDayIso(instant, 'Australia/Sydney')).toBe('2027-04-06');
});
