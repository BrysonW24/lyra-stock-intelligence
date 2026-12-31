import { describe, expect, it } from 'vitest';
import { firstAndNewest, givenIn, knownFrom, quartersToSee, restated, standingOf } from '../first-newest';
import type { CompanyFacts } from '../parse';

/** A made-up company with a calendar year, in the shape SEC's company facts answer with. No reply here was fetched from SEC. */
type Fact = { start: string; end: string; val: number; filed: string; form: string; accn: string; fy: number; fp: string };
const M = 1e6;
const fact = (start: string, end: string, millions: number, filed: string, accn: string, form = '10-Q'): Fact =>
  ({ start, end, val: Math.round(millions * M), filed, form, accn, fy: Number(end.slice(0, 4)), fp: form.startsWith('10-K') ? 'FY' : 'Q1' });
const company = (tags: Record<string, Fact[]>): CompanyFacts =>
  ({ facts: { 'us-gaap': Object.fromEntries(Object.entries(tags).map(([tag, rows]) => [tag, { units: { USD: rows } }])) } });

const Q1 = fact('2025-01-01', '2025-03-31', 100, '2025-05-01', 'A-25-1');
const Q2 = fact('2025-04-01', '2025-06-30', 110, '2025-08-01', 'A-25-2');
const NINE = fact('2025-01-01', '2025-09-30', 330, '2025-11-01', 'A-25-3');
const YEAR = fact('2025-01-01', '2025-12-31', 470, '2026-02-10', 'A-26-0', '10-K');
/** Its own quarter in the next year, so that report is for that quarter and gives the older one beside it. */
const NEXT = fact('2026-01-01', '2026-03-31', 130, '2026-05-01', 'A-26-1');
const sales = (...rows: Fact[]) => firstAndNewest(company({ Revenues: rows }));
const at = (pairs: ReturnType<typeof sales>, end: string) => pairs.find((pair) => pair.periodEnd === end)!.sales;

describe('a quarter as first reported, beside the newest', () => {
  it('is the same on both sides while no later report changes it', () => {
    const pair = at(sales(Q1, { ...Q1, filed: '2026-05-01', accn: 'A-26-1' }, NEXT), '2025-03-31');
    expect(standingOf(pair)).toBe('same');
    expect(pair).toMatchObject({ first: { value: 100 * M, filing: { accession: 'A-25-1' } }, newest: { value: 100 * M } });
  });

  it('keeps the first figure and its report, and gives the newest with the report that changed it', () => {
    const pair = at(sales(Q1, fact(Q1.start, Q1.end, 96, '2026-05-01', 'A-26-1'), NEXT), '2025-03-31');
    expect(standingOf(pair)).toBe('changed');
    expect(pair).toEqual({
      first: { value: 100 * M, filing: { form: '10-Q', filed: '2025-05-01', accession: 'A-25-1' } },
      newest: { value: 96 * M, filing: { form: '10-Q', filed: '2026-05-01', accession: 'A-26-1' } },
    });
  });

  it('keeps every figure in between, and counts one changed and later changed back as changed', () => {
    const pair = at(sales(Q1, fact(Q1.start, Q1.end, 96, '2025-08-01', 'A-25-9', '10-Q/A'), fact(Q1.start, Q1.end, 100, '2026-05-01', 'A-26-1'), NEXT), '2025-03-31');
    expect(pair?.between?.map((side) => side.value)).toEqual([96 * M]);
    expect(pair?.newest?.value).toBe(100 * M);
    expect(standingOf(pair)).toBe('changed');
  });

  it('keeps the later figure when the first is not known, and never puts it in the first one\'s place', () => {
    const pair = at(sales(fact(Q1.start, Q1.end, 96, '2026-05-01', 'A-26-1'), NEXT), '2025-03-31');
    expect(pair).toMatchObject({ first: null, newest: { value: 96 * M, filing: { accession: 'A-26-1' } } });
    expect(standingOf(pair)).toBe('no first');
  });

  it('works both sides of a last quarter out from the year and the nine months, and names all four reports', () => {
    const later = [fact(YEAR.start, YEAR.end, 450, '2027-02-10', 'A-27-0', '10-K'), fact(NINE.start, NINE.end, 320, '2026-11-01', 'A-26-3')];
    const pair = at(sales(NINE, YEAR, ...later), '2025-12-31');
    expect(pair).toMatchObject({
      first: { value: 140 * M, filing: { accession: 'A-26-0' }, nineMonths: { accession: 'A-25-3' } },
      newest: { value: 130 * M, filing: { accession: 'A-27-0' }, nineMonths: { accession: 'A-26-3' } },
    });
    expect(knownFrom(pair!.first!)).toBe('2026-02-10');
  });

  it('says the newest is not known when a report changed the year and not its nine months, and names that report', () => {
    const pair = at(sales(NINE, YEAR, fact(YEAR.start, YEAR.end, 450, '2027-02-10', 'A-27-0', '10-K')), '2025-12-31');
    expect(pair).toMatchObject({ first: { value: 140 * M }, newest: null, changedBy: { form: '10-K', filed: '2027-02-10' } });
    expect(standingOf(pair)).toBe('no newest');
  });

  it('gives null for a measure the company does not file, which is not nought', () => {
    const pairs = sales(Q1, Q2);
    expect(pairs.map((pair) => pair.grossProfit)).toEqual([null, null]);
    expect(givenIn(pairs)).toEqual(['sales']);
    expect(standingOf(null)).toBe('none');
  });

  it('has nothing for a company with no quarters', () => {
    expect(firstAndNewest(company({}))).toEqual([]);
  });
});

describe('what counts as another figure', () => {
  it('is not a change of rounding, and is any real one', () => {
    expect(restated(2_257_400_000, 2_257_000_000)).toBe(false);
    expect(restated(2_257_400_000, 2_256_000_000)).toBe(true);
    expect(restated(2_257_000_000, 2_258_000_000)).toBe(true);
    expect(restated(-59_700_000, -60_000_000)).toBe(false);
  });
});

describe('how many quarters there are to see', () => {
  it('is none when every figure is as first reported', () => {
    expect(quartersToSee(sales(Q1, Q2))).toBe(0);
  });

  it('counts a quarter once, whichever of its figures differ', () => {
    const changed = [fact(Q1.start, Q1.end, 96, '2026-05-01', 'A-26-1'), NEXT];
    const profit = [Q1, Q2, ...changed].map((row) => ({ ...row, val: row.val / 10 }));
    expect(quartersToSee(firstAndNewest(company({ Revenues: [Q1, Q2, ...changed], NetIncomeLoss: profit })))).toBe(1);
  });

  it('counts a quarter with one side not known', () => {
    expect(quartersToSee(sales(fact(Q1.start, Q1.end, 96, '2026-05-01', 'A-26-1'), NEXT))).toBe(1);
  });

  it('is none when the only gap is a figure with neither side, which no report changed', () => {
    const pairs = firstAndNewest(company({ Revenues: [Q1, Q2], NetIncomeLoss: [Q1] }));
    expect(pairs.map((pair) => standingOf(pair.netIncome))).toEqual(['same', 'none']);
    expect(quartersToSee(pairs)).toBe(0);
  });
});
