/** A year as first reported, kept beside what the newest report says of it. Real SEC figures, in millions. */
import { describe, expect, it } from 'vitest';
import { reportedYears, type ReportedYear } from '../first-reported';
import { knownBy } from '../parse';
import { COMPANY_FACTS } from './fixtures/company-periods';

const yearOf = (symbol: string, periodEnd: string) => reportedYears(COMPANY_FACTS[symbol]!).find((year) => year.periodEnd === periodEnd)!;
const said = (side: ReportedYear['first']) => side && [side.sales, side.gross, side.operating, side.profit].map((value) => (value === null ? null : value / 1e6));

describe('a year as first reported', () => {
  it('keeps the first figures when a later report restates the year', () => {
    const amd = yearOf('AMD', '2017-12-30');
    expect(said(amd.first)).toEqual([5329, 1823, 204, 43]);
    expect(amd.first!.filing).toMatchObject({ form: '10-K', filed: '2018-02-27' });
    // The rule for counting sales changed, and the year's profit became a loss.
    expect(said(amd.newest)).toEqual([5253, 1787, 127, -33]);
    expect(amd.newest.filing).toMatchObject({ form: '10-K', filed: '2020-02-04' });
  });

  it('keeps them when a division has left the accounts since', () => {
    const wdc = yearOf('WDC', '2024-06-28');
    expect(said(wdc.first)).toEqual([13003, 2945, -317, -798]);
    expect(said(wdc.newest)).toEqual([6317, 1773, -403, -798]);
  });

  it('gives one filing on both sides until a later report gives the year again', () => {
    const apple = yearOf('AAPL', '2026-09-26');
    expect(apple.first).toEqual(apple.newest);
    // The same figures given again a year later are still two filings.
    const before = yearOf('AAPL', '2025-09-27');
    expect(said(before.first)).toEqual(said(before.newest));
    expect(before.first!.filing!.filed).toBe('2025-10-31');
    expect(before.newest.filing!.filed).toBe('2026-11-03');
  });

  it('says a first figure is not known when the year was first seen beside a later one', () => {
    // Uber was not listed when 2018 ended: its first yearly report, in March 2020, is for 2019.
    expect(yearOf('UBER', '2018-12-31').first).toBeNull();
    expect(yearOf('UBER', '2018-12-31').newest.filing).not.toBeNull();
  });

  it('knows no later figure on an earlier day', () => {
    const then = reportedYears(knownBy(COMPANY_FACTS.AMD!, Date.parse('2018-03-01'))).find((year) => year.periodEnd === '2017-12-30')!;
    expect(said(then.newest)).toEqual([5329, 1823, 204, 43]);
    expect(then.first).toEqual(then.newest);
  });

  it('has no years for a company that reports in euros', () => {
    expect(reportedYears(COMPANY_FACTS.ASML!)).toEqual([]);
  });
});
