/**
 * 19 real ASX announcements and 11 real splits, and the trading day each belongs to: the half that
 * real-filings.test.ts does not hold (its 30 are all US filings).
 *
 * The list and its days were written down by hand on 31 Dec 2026, before the app's rule or its price source was asked,
 * by someone who built none of the dots.
 *
 * Announcements: the day and time are as Market Index or InvestSMART print them, read from public search entries. Both
 * sites refuse automated readers, so no page was opened, each time has one source, and this is not each company's newest
 * item. Market Index writes "AEST" beside a December time, when Sydney is on summer time; the last test shows no answer
 * here turns on which was meant.
 *
 * Splits: the first day at the new price, from the company's own filing or the ASX's notice, but for four whose source
 * was second-hand (NOW, CLA.AX, AMS.AX, WZR.AX). The stamps are what the app's own request to its price source gave.
 * Two rows of the first list were wrong, and the source was right:
 * - Carvana was down for 7 May, the day its March notice expected. Its later 8-K and S-8 say 8 May, and it still closed
 *   at the old price on the 7th.
 * - Celsius Resources was down for 14 September. That timetable was conditional, and the price shows no consolidation.
 */
import { describe, expect, it } from 'vitest';
import { whereADotSits } from '@/components/tickers/where-a-dot-sits';
import { isTradingDayOn } from '@/lib/market-calendar';
import { parseActions } from '@/lib/market/corporate-actions';

/** Company, the day and time printed, and the trading day it belongs to. */
const ANNOUNCEMENTS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['BHP.AX', '2026-07-10', '17:14', '2026-07-13'], // a Friday, after the close
  ['BHP.AX', '2026-07-16', '08:39', '2026-07-16'], // quarterly report
  ['BHP.AX', '2026-10-20', '08:24', '2026-10-20'], // quarterly report
  ['WBC.AX', '2026-11-02', '07:30', '2026-11-02'], // full-year results
  ['NAB.AX', '2026-11-05', '08:01', '2026-11-05'], // full-year results
  ['ANZ.AX', '2026-11-09', '07:30', '2026-11-09'], // full-year results
  ['GTK.AX', '2026-11-23', '07:30', '2026-11-23'], // full-year results
  ['SHV.AX', '2026-11-24', '08:47', '2026-11-24'], // full-year results
  ['CYM.AX', '2026-12-03', '16:31', '2026-12-04'], // director's interest notice
  ['BAK.AX', '2026-12-03', '19:21', '2026-12-04'], // director's interest notice
  ['WOW.AX', '2026-12-04', '14:06', '2026-12-04'], // while the market was open
  ['BJY.AX', '2026-12-04', '17:47', '2026-12-07'], // a Friday, after the close
  ['WOW.AX', '2026-12-08', '14:49', '2026-12-08'], // while the market was open
  ['ABV.AX', '2026-12-11', '20:25', '2026-12-14'], // a Friday, after the close
  ['WOW.AX', '2026-12-14', '09:17', '2026-12-14'], // before the open
  ['SRZ.AX', '2026-12-17', '18:16', '2026-12-18'], // director's interest notices
  ['MMS.AX', '2026-12-24', '08:19', '2026-12-24'], // a short day, before the open
  ['RAD.AX', '2026-12-24', '11:42', '2026-12-24'], // a short day, while the market was open
  ['TCG.AX', '2026-12-24', '15:22', '2026-12-29'], // a short day, after its 2:10pm close: Christmas, a weekend and a holiday follow
];

/** Every ASX session from 1 July to 30 December 2026, written without the app's calendar. */
const SESSIONS = Array.from({ length: 183 }, (_, i) => new Date(Date.UTC(2026, 6, 1 + i)))
  .filter((day) => day.getUTCDay() % 6 !== 0)
  .map((day) => day.toISOString().slice(0, 10))
  .filter((day) => day !== '2026-12-25' && day !== '2026-12-28');

/** Sydney is 11 hours ahead of UTC from 4 October 2026, and 10 before it. */
const sydney = (day: string, time: string) => `${day}T${time}:00${day >= '2026-10-04' ? '+11:00' : '+10:00'}`;
const place = (at: string, symbol: string) => whereADotSits({ kind: 'published', at }, { dates: SESSIONS, lastDayFinished: true }, symbol);

describe('19 real ASX announcements', () => {
  it('holds each side of the close, and a short day', () => {
    expect(ANNOUNCEMENTS).toHaveLength(19);
    expect(ANNOUNCEMENTS.filter(([, day, , session]) => day !== session)).toHaveLength(7);
    expect(SESSIONS[0]).toBe('2026-07-01');
    expect(SESSIONS[SESSIONS.length - 1]).toBe('2026-12-30');
  });

  it.each(ANNOUNCEMENTS)('%s, %s at %s, sits on %s', (symbol, day, time, session) => {
    expect(place(sydney(day, time), symbol)).toEqual({ placed: true, session });
  });

  it('gives the same days if the printed "AEST" is taken as written', () => {
    for (const [symbol, day, time, session] of ANNOUNCEMENTS) expect(place(`${day}T${time}:00+10:00`, symbol), `${symbol} ${day}`).toEqual({ placed: true, session });
  });
});

const NEW_YORK = 'America/New_York';
const SYDNEY = 'Australia/Sydney';
/** Company, the exchange's zone, the price source's stamp, shares after and before, and the first day at the new price. */
const SPLITS: ReadonlyArray<readonly [string, string, number, number, number, string]> = [
  ['NFLX', NEW_YORK, 1763389800, 10, 1, '2025-11-17'],
  ['NOW', NEW_YORK, 1766068200, 5, 1, '2025-12-18'],
  ['AMC.AX', SYDNEY, 1768258800, 1, 5, '2026-01-13'], // the ASX went two days before New York: AMCR, below
  ['AMCR', NEW_YORK, 1768487400, 1, 5, '2026-01-15'],
  ['BKNG', NEW_YORK, 1775482200, 25, 1, '2026-04-06'],
  ['CVNA', NEW_YORK, 1778247000, 5, 1, '2026-05-08'],
  ['KLAC', NEW_YORK, 1781271000, 10, 1, '2026-06-12'],
  ['CRWD', NEW_YORK, 1782999000, 4, 1, '2026-07-02'],
  ['AMS.AX', SYDNEY, 1795561200, 1, 20, '2026-11-25'],
  ['WZR.AX', SYDNEY, 1795734000, 1, 100, '2026-11-27'],
];

const answer = (exchangeTimezoneName: string, splits: Record<string, unknown>) => ({ chart: { result: [{ meta: { currency: 'USD', exchangeTimezoneName }, events: { splits } }] } });

describe('11 real splits', () => {
  it.each(SPLITS)('%s (%s, stamp %s), %s for %s, is on %s', (symbol, zone, date, after, before, day) => {
    const read = parseActions(answer(zone, { [date]: { date, numerator: after, denominator: before } }), '2026-12-31T00:00:00Z');
    expect(read?.splits).toEqual([{ date: day, factor: after / before, label: `${after}-for-${before}` }]);
    expect(isTradingDayOn(day, symbol.endsWith('.AX') ? 'ASX' : 'US')).toBe(true);
  });

  it('CLA.AX, a consolidation set for September that did not go ahead, has none', () => {
    expect(parseActions(answer(SYDNEY, {}), '2026-12-31T00:00:00Z')?.splits).toEqual([]);
  });
});
