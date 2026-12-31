/**
 * 30 real filings and the trading day each belongs to, for the dots on the price line.
 *
 * The list was fixed before any answer was read: 15 companies, each one's newest 10-Q or 10-K and its newest 8-K
 * with results (item 2.02), filed by 30 Dec 2026. The filing day and accepted time are as SEC's own list gives them
 * (data.sec.gov/submissions, read 31 Dec 2026). The trading day was worked out apart from this code, from
 * New York's clock and the NYSE's 2026 days.
 *
 * What stands behind the clock: SEC's rule that a filing accepted after 5:30pm New York carries a later day, for all
 * 30; and, for the 15 results 8-Ks, a public notice or news time saying before the open or after the close. SEC's page for
 * each filing refused an automated reader, so its printed time was not compared. No ASX filing is here: the app has
 * no source that gives one a time.
 */
import { describe, expect, it } from 'vitest';
import { whereADotSits } from '@/components/tickers/where-a-dot-sits';
import { nyParts } from '@/lib/market-calendar';
import { acceptedInstant } from '@/lib/sec/filing-index';

/** Company, form, filing day, SEC's accepted time, and the trading day it belongs to. */
const FILINGS: ReadonlyArray<readonly [string, string, string, string, string]> = [
  ['AAPL', '10-K', '2026-11-03', '2026-11-03T13:05:15.000Z', '2026-11-03'], // 11-03 08:05 New York · 0000320193-26-000026
  ['AAPL', '8-K', '2026-11-02', '2026-11-02T21:30:23.000Z', '2026-11-03'], // 11-02 16:30 New York · 0000320193-26-000024
  ['MSFT', '10-Q', '2026-10-28', '2026-10-28T20:07:39.000Z', '2026-10-29'], // 10-28 16:07 New York · 0001193125-26-436133
  ['MSFT', '8-K', '2026-10-28', '2026-10-28T20:04:44.000Z', '2026-10-29'], // 10-28 16:04 New York · 0001193125-26-436122
  ['NVDA', '10-Q', '2026-12-09', '2026-12-09T21:41:29.000Z', '2026-12-10'], // 12-09 16:41 New York · 0001045810-26-000101
  ['NVDA', '8-K', '2026-11-17', '2026-11-17T21:20:51.000Z', '2026-11-18'], // 11-17 16:20 New York · 0001045810-26-000088
  ['AMZN', '10-Q', '2026-10-30', '2026-10-29T22:20:46.000Z', '2026-10-30'], // 10-29 18:20 New York · 0001018724-26-000040
  ['AMZN', '8-K', '2026-10-29', '2026-10-29T20:05:27.000Z', '2026-10-30'], // 10-29 16:05 New York · 0001018724-26-000038
  ['GOOGL', '10-Q', '2026-10-29', '2026-10-29T00:29:06.000Z', '2026-10-29'], // 10-28 20:29 New York · 0001652044-26-000084
  ['GOOGL', '8-K', '2026-10-28', '2026-10-28T20:01:33.000Z', '2026-10-29'], // 10-28 16:01 New York · 0001652044-26-000080
  ['META', '10-Q', '2026-10-22', '2026-10-22T00:00:08.000Z', '2026-10-22'], // 10-21 20:00 New York · 0001628280-26-066773
  ['META', '8-K', '2026-10-21', '2026-10-21T20:03:35.000Z', '2026-10-22'], // 10-21 16:03 New York · 0001628280-26-066700
  ['TSLA', '10-Q', '2026-10-22', '2026-10-22T00:12:41.000Z', '2026-10-22'], // 10-21 20:12 New York · 0001628280-26-066775
  ['TSLA', '8-K', '2026-10-21', '2026-10-21T20:41:42.000Z', '2026-10-22'], // 10-21 16:41 New York · 0001628280-26-066738
  ['JPM', '10-Q', '2026-11-03', '2026-11-03T21:17:12.000Z', '2026-11-04'], // 11-03 16:17 New York · 0001628280-26-069523
  ['JPM', '8-K', '2026-10-13', '2026-10-13T10:30:38.000Z', '2026-10-13'], // 10-13 06:30 New York · 0001628280-26-065582
  ['WMT', '10-Q', '2026-11-30', '2026-11-30T21:08:59.000Z', '2026-12-01'], // 11-30 16:08 New York · 0000104169-26-000174
  ['WMT', '8-K', '2026-11-19', '2026-11-19T11:58:52.000Z', '2026-11-19'], // 11-19 06:58 New York · 0000104169-26-000168
  ['KO', '10-Q', '2026-10-28', '2026-10-28T18:22:38.000Z', '2026-10-28'], // 10-28 14:22 New York · 0001628280-26-067844
  ['KO', '8-K', '2026-10-27', '2026-10-27T10:58:13.000Z', '2026-10-27'], // 10-27 06:58 New York · 0001628280-26-067403
  ['CAT', '10-Q', '2026-11-04', '2026-11-04T15:49:09.000Z', '2026-11-04'], // 11-04 10:49 New York · 0000018230-26-000057
  ['CAT', '8-K', '2026-10-29', '2026-10-29T10:33:40.000Z', '2026-10-29'], // 10-29 06:33 New York · 0000018230-26-000052
  ['ORCL', '10-Q', '2026-12-15', '2026-12-15T21:10:12.000Z', '2026-12-16'], // 12-15 16:10 New York · 0001193125-26-497485
  ['ORCL', '8-K', '2026-12-14', '2026-12-14T21:15:02.000Z', '2026-12-15'], // 12-14 16:15 New York · 0001193125-26-495937
  ['CRM', '10-Q', '2026-12-03', '2026-12-02T23:25:09.000Z', '2026-12-03'], // 12-02 18:25 New York · 0001108524-26-000260
  ['CRM', '8-K', '2026-12-02', '2026-12-02T21:06:37.000Z', '2026-12-03'], // 12-02 16:06 New York · 0001108524-26-000258
  ['COST', '10-Q', '2026-12-16', '2026-12-16T21:38:13.000Z', '2026-12-17'], // 12-16 16:38 New York · 0000909832-26-000185
  ['COST', '8-K', '2026-12-10', '2026-12-10T21:20:01.000Z', '2026-12-11'], // 12-10 16:20 New York · 0000909832-26-000181
  ['LLY', '10-Q', '2026-10-29', '2026-10-29T15:35:46.000Z', '2026-10-29'], // 10-29 11:35 New York · 0000059478-26-000108
  ['LLY', '8-K', '2026-10-29', '2026-10-29T11:03:30.000Z', '2026-10-29'], // 10-29 07:03 New York · 0000059478-26-000104
];

/** Companies that gave their results out before New York opened. The other results came after its close. */
const BEFORE_THE_OPEN = ['JPM', 'WMT', 'KO', 'CAT', 'LLY'];

/** Every New York session from 1 Oct to 30 Dec 2026, written without the app's calendar. */
const SESSIONS = Array.from({ length: 91 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)))
  .filter((day) => day.getUTCDay() % 6 !== 0)
  .map((day) => day.toISOString().slice(0, 10))
  .filter((day) => day !== '2026-11-26' && day !== '2026-12-25');

describe('30 real filings', () => {
  it('is 15 companies, a report and a results notice each', () => {
    expect(FILINGS).toHaveLength(30);
    expect(new Set(FILINGS.map(([symbol]) => symbol)).size).toBe(15);
    expect(FILINGS.filter(([, form]) => form === '8-K')).toHaveLength(15);
  });

  it.each(FILINGS)('%s %s filed %s, accepted %s, sits on %s', (symbol, _form, filed, acceptedAt, session) => {
    const at = acceptedInstant({ filed, acceptedAt });
    expect(at).toBe(acceptedAt);
    expect(whereADotSits({ kind: 'published', at: at! }, { dates: SESSIONS, lastDayFinished: true }, symbol)).toEqual({ placed: true, session });
  });

  it.each(FILINGS.filter(([, form]) => form === '8-K'))('%s %s of %s, accepted %s, is on the side of the session the company gave', (symbol, _form, _filed, acceptedAt) => {
    const { minutes } = nyParts(new Date(acceptedAt));
    if (BEFORE_THE_OPEN.includes(symbol)) expect(minutes).toBeLessThan(9 * 60 + 30);
    else expect(minutes).toBeGreaterThanOrEqual(16 * 60);
  });
});
