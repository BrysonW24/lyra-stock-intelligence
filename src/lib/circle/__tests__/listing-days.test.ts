/** The calendar page and the morning reads take a day from the listings table only when it is a listing day. */
import { describe, expect, it } from 'vitest';

import { readCalendarRows } from '@/lib/calendar-live';
import { marketInputs, type LiveSources } from '@/lib/circle/read-sources';

const NOW = new Date('2026-12-16T21:30:00Z');
const at = (symbol: string, ipo_date: string, status: string, provider_status: string | null) => ({ symbol, company_name: `${symbol} Inc`, ipo_date, exchange: 'NYSE', status, provider_status, offer_price: 10 });
const STORED = [
  at('DUE', '2026-12-18', 'upcoming', 'expected'),
  at('TERMS', '2026-12-17', 'priced', 'priced'),
  at('TRADED', '2026-12-16', 'recent', 'priced'),
  // Filed today, as the job stored it before it knew the word, and as it stores it now.
  at('FILEDOLD', '2026-12-16', 'upcoming', 'filed'),
  at('FILEDNEW', '2026-12-16', 'filed', 'filed'),
  at('GONE', '2026-12-19', 'withdrawn', 'withdrawn'),
  at('UNSAID', '2026-12-16', 'recent', null),
  at('DROPPED', '2026-12-20', 'unconfirmed', 'missing'),
];

/** Answers every table with nothing except the listings, and gives only the columns that were asked for. */
const db = {
  from: (table: string) => {
    let rows: Record<string, unknown>[] = table === 'ipos' ? STORED : [];
    const query: Record<string, unknown> = {
      select: (columns: string) => {
        const asked = columns.split(',').map((column) => column.trim());
        if (!asked.includes('*')) rows = rows.map((row) => Object.fromEntries(asked.map((column) => [column, row[column]])));
        return query;
      },
      then: (done: (answer: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
    };
    for (const step of ['eq', 'gte', 'lte', 'gt', 'lt', 'in', 'is', 'not', 'or', 'order', 'limit', 'range', 'contains', 'overlaps']) query[step] = () => query;
    return query;
  },
};

describe('a day in the listings table', () => {
  it('is on the calendar page only when it is a listing day', async () => {
    const { events, unavailable } = await readCalendarRows(db as never, NOW);
    expect(unavailable).toBeFalsy();
    expect(events.map((event) => event.ticker).sort()).toEqual(['DUE', 'TERMS', 'TRADED']);
  });

  it('reaches the morning reads with the status every screen gives it, and never for a company that has only filed or withdrew', async () => {
    const io: LiveSources = { client: db as unknown as LiveSources['client'], headlines: async () => [], filings: async () => [], world: async () => { throw new Error('no board'); } };
    const { ipos } = await marketInputs(io, NOW.getTime());
    expect(Object.fromEntries(ipos!.map((ipo) => [ipo.symbol, ipo.status]))).toEqual({ DUE: 'upcoming', TERMS: 'priced', TRADED: 'recent', UNSAID: 'unconfirmed', DROPPED: 'unconfirmed' });
  });
});
