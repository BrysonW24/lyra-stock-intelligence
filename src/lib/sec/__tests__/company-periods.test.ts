/**
 * Thirty real company years: what Lyra reads from SEC's data against what the company printed. Ratios are worked out here from
 * the printed amounts, and may differ by no more than the rounding of those amounts allows.
 */
import { describe, expect, it } from 'vitest';
import { reportedYears } from '../first-reported';
import { MAX_AGE_DAYS, days, parseCompanyFacts } from '../parse';
import { COMPANY_FACTS, PRINTED, PRINTED_DEBT, reportDay, type PrintedPeriod } from './fixtures/company-periods';

const M = 1_000_000;
const DAY = 86_400_000;
const on = (day: string) => Date.parse(`${day}T23:00:00Z`);
const readOn = (symbol: string, day: string) => parseCompanyFacts(COMPANY_FACTS[symbol]!, on(day));
const own = ({ symbol, periodEnd }: PrintedPeriod) => readOn(symbol, reportDay(symbol, periodEnd))!;
const named = PRINTED.map((period) => [`${period.symbol} ${period.periodEnd}`, period] as const);

/** Half of the last digit printed: Snowflake prints thousands, the others millions. */
const half = (period: PrintedPeriod) => (Number.isInteger(period.revenue) ? 0.5 : 0.0005) + 1e-9;

function expectAmount(got: number | null, printed: number, slack: number) {
  expect(got).not.toBeNull();
  expect(Math.abs(got! / M - printed)).toBeLessThanOrEqual(slack);
}

/** `top / bottom` for every amount the two printed figures can stand for. */
function expectShare(got: number | null | undefined, top: number, bottom: number, slack: number, less = 0) {
  expect(typeof got).toBe('number');
  const ends = [top - slack, top + slack].flatMap((a) => [bottom - slack, bottom + slack].map((b) => (a / b - less) * 100));
  expect(got!).toBeGreaterThanOrEqual(Math.min(...ends));
  expect(got!).toBeLessThanOrEqual(Math.max(...ends));
}

describe('the thirty years', () => {
  it('are ten companies, with losses, year ends that are not December, and years restated later', () => {
    expect(PRINTED).toHaveLength(30);
    expect(new Set(PRINTED.map(({ symbol }) => symbol)).size).toBe(10);
    expect(PRINTED.filter(({ netIncome }) => netIncome < 0).length).toBeGreaterThanOrEqual(10);
    expect(PRINTED.filter(({ periodEnd }) => !periodEnd.includes('-12-')).length).toBeGreaterThanOrEqual(15);
    expect(PRINTED.filter(({ later }) => later).length).toBeGreaterThanOrEqual(5);
  });

  it.each(named)('%s matches what the company printed', (_name, period) => {
    const got = own(period);
    const slack = half(period);
    expect(Math.abs(days(got.periodEnd, period.periodEnd))).toBe(0);
    expect(got.filed).toBe(reportDay(period.symbol, period.periodEnd));
    expect(got.form).toBe('10-K');

    expectAmount(got.revenue, period.revenue, slack);
    expectAmount(got.netIncome, period.netIncome, slack);
    expectAmount(got.cash, period.cash, slack);
    expectAmount(got.freeCashFlow, period.operatingCash - period.capex, 2 * slack);
    expectShare(got.revenueGrowth, period.revenue, period.priorRevenue, slack, 1);
    expectShare(got.operatingMargin, period.operatingIncome, period.revenue, slack);
    expectShare(got.sharesGrowth, period.dilutedShares, period.priorDilutedShares, slack, 1);
    // Oracle and Uber print no gross profit, so there is no margin to give.
    if (period.grossProfit === null) expect(got.grossMargin).toBeNull();
    else expectShare(got.grossMargin, period.grossProfit, period.revenue, slack);
  });
});

describe('debt, which companies do not all write the same way', () => {
  /** Lyra's long-term debt less the balance sheet's two lines, oldest year first, in US$ millions. */
  const APART: Record<string, { by: number[]; why: string }> = {
    MSFT: { by: [17, -22, -40], why: 'the note it is read from is rounded to a tenth of a billion' },
    AMD: { by: [70, 136, 0], why: 'the balance sheet puts the part due in a year inside short-term debt' },
    MU: { by: [-1281, -2054, -3044], why: 'the balance sheet adds finance leases' },
    UBER: { by: [84, 354, 112], why: 'the balance sheet puts the part due in a year in other lines' },
    ORCL: { by: [10605, 7271, 7199], why: 'the balance sheet puts the part due in a year inside "notes payable and other borrowings"' },
  };

  it.each([...new Set(PRINTED.map(({ symbol }) => symbol))])('%s is the balance sheet, or apart from it by a known amount', (symbol) => {
    PRINTED.filter((period) => period.symbol === symbol).forEach((period, i) => {
      const got = own(period).longTermDebt;
      // Snowflake had none in its first year here, so there is none to read: not known, and never said to be nought.
      if (period.longTermDebt === null) expect(got).toBeNull();
      else expectAmount(got, period.longTermDebt + (period.currentDebt ?? 0) + (APART[symbol]?.by[i] ?? 0), half(period));
    });
  });
});

describe('debt under the names that were not read, or were only a part', () => {
  it.each(PRINTED_DEBT.map((printed) => [`${printed.symbol} ${printed.periodEnd}`, printed] as const))('%s is all of it, or not known', (_name, { symbol, periodEnd, later, due, leases = 0 }) => {
    const got = readOn(symbol, reportDay(symbol, periodEnd))!;
    expect(got.periodEnd).toBe(periodEnd);
    // Cognizant's filing does not say its US$33m of short-term debt belongs to the US$543m, so neither is given as the whole.
    // Ondas files four kinds of note due within a year, and which of them belong together is not said.
    if (symbol === 'CTSH' || symbol === 'ONDS') expect(got.longTermDebt).toBeNull();
    // PayPal's part due within a year is in its repayment table before costs, US$1m over what the note prints.
    else expectAmount(got.longTermDebt, later + due - leases, 1.5);
  });
});

describe('years a later report changed', () => {
  const changed = named.filter(([, { later }]) => later);

  it.each(changed)('%s keeps the first figures and the later ones apart', (_name, period) => {
    const year = reportedYears(COMPANY_FACTS[period.symbol]!).find(({ periodEnd }) => periodEnd === period.periodEnd)!;
    const slack = half(period);
    expect(year.first!.filing!.filed).toBe(reportDay(period.symbol, period.periodEnd));
    for (const [side, printed] of [[year.first!, period], [year.newest, period.later!]] as const) {
      expectAmount(side.sales, printed.revenue, slack);
      expectAmount(side.operating, printed.operatingIncome, slack);
      expectAmount(side.profit, printed.netIncome, slack);
    }
    expect(year.newest.filing!.filed > year.first!.filing!.filed).toBe(true);
  });
});

describe('figures that must not be shown', () => {
  it('gives none for a company that reports in euros', () => {
    for (const day of ['2024-02-14', '2025-03-05', '2026-02-25']) expect(readOn('ASML', day)).toBeNull();
  });

  it.each(named)('%s is not known before its report is filed', (_name, period) => {
    const day = new Date(Date.parse(reportDay(period.symbol, period.periodEnd)) - DAY).toISOString().slice(0, 10);
    const got = readOn(period.symbol, day);
    // The year before is the latest then, or there is none yet.
    expect(got === null || got.periodEnd < period.periodEnd).toBe(true);
  });

  it('gives none once the last year read is too old to be the latest', () => {
    const last = Date.parse('2026-09-26T00:00:00Z');
    expect(parseCompanyFacts(COMPANY_FACTS.AAPL!, last + MAX_AGE_DAYS * DAY)?.periodEnd).toBe('2026-09-26');
    expect(parseCompanyFacts(COMPANY_FACTS.AAPL!, last + (MAX_AGE_DAYS + 1) * DAY)).toBeNull();
  });
});
