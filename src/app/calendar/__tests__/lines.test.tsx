// @vitest-environment jsdom
/** /calendar reads a 30-day line only for the names the scan holds that have a date, and none for made-up dates. */
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '@/lib/calendar';

const reads = vi.hoisted(() => ({ calendar: vi.fn(), lines: vi.fn(), view: vi.fn() }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({
    mode: 'supabase', tickers: [], portfolio: [], watchlist: [],
    signals: [{ symbol: 'ADBX' }, { symbol: 'NODT' }, { symbol: 'KSLX', sample: true }],
  }),
}));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: reads.calendar }));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => 'Australia/Sydney' }));
vi.mock('@/lib/watch-lines', () => ({ readScanLines: reads.lines }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/calendar/CalendarView', () => ({ CalendarView: (props: unknown) => { reads.view(props); return null; } }));

import CalendarPage from '@/app/calendar/page';

const report = (ticker: string): CalendarEvent => ({ id: ticker, date: '2026-12-15', type: 'earnings', ticker, title: `${ticker} Earnings`, importance: 'high' });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T01:00:00Z'), toFake: ['Date'] });
  reads.lines.mockReturnValue(Promise.resolve({}));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  reads.lines.mockReset();
  reads.view.mockClear();
});

it('asks for the lines of the scanned names with a date, and hands them over still being read', async () => {
  reads.calendar.mockResolvedValue({ events: [report('ADBX'), report('KSLX')], source: 'live', updatedAt: null });
  render(await CalendarPage());
  expect(reads.lines).toHaveBeenCalledTimes(1);
  expect((reads.lines.mock.calls[0]![0] as { signals: Array<{ symbol: string }> }).signals.map(({ symbol }) => symbol)).toEqual(['ADBX']);
  expect((reads.view.mock.calls[0]![0] as { lines: unknown }).lines).toBeInstanceOf(Promise);
});

it('asks for none where no scanned name has a date', async () => {
  reads.calendar.mockResolvedValue({ events: [report('KSLX')], source: 'live', updatedAt: null });
  render(await CalendarPage());
  expect(reads.lines).not.toHaveBeenCalled();
});
