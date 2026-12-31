/** A company that left the market has no results day ahead of it, on the calendar or in the morning reads. QRVO ended on 5 Oct 2026. */
import { describe, expect, it } from 'vitest';
import { readCalendarRows } from '@/lib/calendar-live';
import { companyInputs } from '@/lib/circle/read-sources';
import { demoDashboardData } from '@/lib/demo-data';
import { ENDED_SYMBOLS, hasEndedBy } from '@/lib/ended-listings';

const results = (ticker: string, event_date: string) => ({ event_id: `${ticker}-${event_date}`, symbol: ticker, ticker, event_type: 'earnings', title: `${ticker} Earnings`, event_title: `${ticker} Earnings`, event_date, importance: 'high', source_name: 'Company' });

/** Answers company_events with these rows, and every other table with nothing. */
function db(rows: Record<string, unknown>[]) {
  return {
    from: (table: string) => {
      const answer = { data: table === 'company_events' ? rows : [], error: null };
      const chain: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve(answer).then(done) };
      for (const step of ['select', 'eq', 'neq', 'in', 'is', 'or', 'gte', 'lte', 'order', 'limit', 'range']) chain[step] = () => chain;
      return chain;
    },
  };
}

describe('the dates of a company that left the market', () => {
  it('stop on the day it ended, and those before it stand', () => {
    expect(hasEndedBy('QRVO', '2026-10-04')).toBe(false);
    expect(hasEndedBy('qrvo', '2026-10-05')).toBe(true);
    expect(hasEndedBy('NVDA', '2027-01-28')).toBe(false);
    expect(hasEndedBy(null, '2027-01-28')).toBe(false);
  });

  it('are not on the calendar', async () => {
    const { events } = await readCalendarRows(db([results('QRVO', '2027-01-28'), results('NVDA', '2027-01-28')]) as never, new Date('2027-01-20T00:00:00Z'));
    expect(events.map((event) => event.ticker)).toEqual(['NVDA']);
  });

  it('are not in the morning reads', async () => {
    const { earnings } = await companyInputs(db([results('QRVO', '2027-01-28'), results('NVDA', '2027-01-28')]) as never, Date.parse('2027-01-20T00:00:00Z'));
    expect(earnings!.map((row) => row.symbol)).toEqual(['NVDA']);
  });

  it('and the sample list has none of these companies', () => {
    const sample = demoDashboardData.tickers.map((ticker) => ticker.symbol);
    expect(sample).toContain('NVDA');
    expect(sample.filter((symbol) => ENDED_SYMBOLS.includes(symbol))).toEqual([]);
  });
});
