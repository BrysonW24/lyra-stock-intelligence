/** A saved contract stays on screen only while its company's newest search still returns it. */
import { describe, expect, it } from 'vitest';
import { ON_RECORD_DAYS, searchedCompanies, stillOnRecord } from '@/lib/ingestion/awards-on-record';

const NOW = new Date('2026-12-31T06:00:00Z');
const LAST = '2026-12-30 13:01:05.226+00';
const row = (id: string, tickers: string[], read_at: unknown, kind = 'contract', amount_usd: unknown = 100) => ({ id, tickers, read_at, kind, amount_usd, source_url: id });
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

  it('keeps a contract that bigger ones only pushed out of a full answer, or whose amount was never stored', () => {
    // As on record for Frequency Electronics on 31 Dec 2026: a US$140K contract took the place of a US$500 one.
    const full = [['a', '18366017'], ['b', '314325.76'], ['c', '139919']].map(([id, usd]) => row(id!, ['FEIM'], LAST, 'contract', usd));
    const old = (usd: unknown) => row('old', ['FEIM'], '2026-12-21 13:00:28+00', 'contract', usd);
    for (const usd of [500, 139_919, null]) expect(ids(stillOnRecord([old(usd), ...full], NOW))).toContain('old');
    // At its old amount this one would have had a place, so that amount no longer stands.
    expect(ids(stillOnRecord([old(200_000), ...full], NOW))).toEqual(['a', 'b', 'c']);
    // A place was free, and the same contract read twice does not fill it.
    expect(ids(stillOnRecord([old(500), ...full.slice(1)], NOW, full.slice(1)))).toEqual(['b', 'c']);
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

it('a cleared balance leaves current awards without displacing another contract or changing a signing', () => {
  const kept = row('positive', ['AAA'], '2026-12-29T12:00:00Z');
  const reversed = row('zero', ['AAA'], LAST, 'contract', '0.00');
  const signed = row('signed', ['AAA'], LAST, 'new_contract', 0);
  expect(stillOnRecord([kept, reversed, signed], NOW, [reversed])).toEqual([kept, signed]);
});

it('keeps the top-three threshold when an older fourth balance was also corrected', () => {
  const full = [1000, 800, 600, 100].map((usd) => row(String(usd), ['FEIM'], LAST, 'contract', usd));
  const prior = [500, 700].map((usd) => row(String(usd), ['FEIM'], '2026-12-21 13:00:28+00', 'contract', usd));
  expect(ids(stillOnRecord(prior, NOW, full))).toEqual(['500']);
});
