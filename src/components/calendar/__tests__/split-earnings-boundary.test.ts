import { expect, it } from 'vitest';
import { eventInZone } from '@/components/calendar/event-time';
import type { CalendarEvent } from '@/lib/calendar';
import { closeOn, isTradingDayOn, US_MARKET_HALF_DAYS } from '@/lib/market-calendar';

const earnings: CalendarEvent = {
  id: 'earnings-TEST-2027-11-26', date: '2027-11-26',
  ticker: 'TEST', type: 'earnings', title: 'TEST earnings', importance: 'high',
};
const split = { date: '2027-11-26', factor: 2, label: '2-for-1' };

it('retains an untimed earnings date beside a split ex-session', () => {
  const read = eventInZone(earnings, 'Australia/Sydney');
  expect(read.time).toBeNull();
  expect(read.event.date).toBe('2027-11-26');
  expect(split.date).toBe(read.event.date);
  expect(isTradingDayOn(split.date, 'US')).toBe(true);
  // A date-only earnings event is not evidence that it happened before or after this close.
});

it('uses the shortened New York session close, not a normal 4pm close', () => {
  expect(US_MARKET_HALF_DAYS.has('2027-11-26')).toBe(true);
  const close = closeOn('2027-11-26');
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: false,
  }).format(close);
  expect(clock).toBe('13:00');
  expect(split.date).toBe('2027-11-26');
});
