/** A saved contract stays on screen only while its company's newest search still returns it. */
import { describe, expect, it } from 'vitest';
import { ON_RECORD_DAYS, searchedCompanies, stillOnRecord } from '@/lib/ingestion/awards-on-record';

const NOW = new Date('2026-12-31T06:00:00Z');
const LAST = '2026-12-30 13:01:05.226+00';
const row = (id: string, tickers: string[], read_at: unknown, kind = 'contract') => ({ id, tickers, read_at, kind });
const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

describe('contracts still on record', () => {
  it('drops what a newer answer for the same company left out, and nothing of another company', () => {
    const rows = [row('gone', ['FEIM'], '2026-12-21 13:00:28+00'), row('kept', ['FEIM'], LAST), row('kept too', ['FEIM'], LAST), row('other', ['TLS'], '2026-12-27 13:00:00+00')];
    expect(ids(stillOnRecord(rows, NOW))).toEqual(['kept', 'kept too', 'other']);
  });

  it('dates the newest answer by the rows the caller did not have', () => {
    const old = row('gone', ['FEIM'], '2026-12-21 13:00:28+00');
    expect(ids(stillOnRecord([old], NOW))).toEqual(['gone']);
    expect(ids(stillOnRecord([old], NOW, [row('elsewhere', ['feim'], LAST)]))).toEqual([]);
  });

  it('drops a company\'s last answer once it is too old to speak for today', () => {
    const at = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
    expect(ids(stillOnRecord([row('in', ['TLS'], at(ON_RECORD_DAYS)), row('out', ['QUBT'], at(ON_RECORD_DAYS + 1))], NOW))).toEqual(['in']);
  });

  it('leaves the other lists alone, and a row with no company or no time', () => {
    const rows = [row('week', ['FEIM'], '2026-10-01T00:00:00Z', 'new_contract'), row('no company', [], '2026-10-01T00:00:00Z'), row('no time', ['FEIM'], null), row('kept', ['FEIM'], LAST)];
    expect(ids(stillOnRecord(rows, NOW))).toEqual(['week', 'no company', 'no time', 'kept']);
    expect(searchedCompanies(rows)).toEqual(['FEIM']);
  });
});
