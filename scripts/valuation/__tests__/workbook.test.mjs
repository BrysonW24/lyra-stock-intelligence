/**
 * The valuation workbook: the saved file is what its three files build, every formula in it says what the one set of sums
 * says, and a gap in the accounts shows as a gap. No network, no database.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILE, buildWorkbook, readFiles } from '../build.mjs';
import { checkFormulas } from '../formulas.mjs';
import { keepFacts } from '../keep-facts.mjs';
import { Sheet } from '../spreadsheet.mjs';

const [facts, inputs] = readFiles();
const without = (company, tag) => ({ ...facts, facts: facts.facts.filter((row) => !(row.company === company && row.tag === tag)) });
const withMethod = (changes) => ({ ...inputs, method: { ...inputs.method, ...changes } });
const cell = ({ sheets }, name, ref) => sheets.find((sheet) => sheet.name === name).cells.get(ref).value;

describe('the saved workbook', () => {
  it('is what its files build, byte for byte', () => {
    expect(buildWorkbook(facts, inputs).bytes.equals(readFileSync(FILE))).toBe(true);
  });

  it('opens on the answers beside the dated price', () => {
    const book = buildWorkbook(facts, inputs);
    const row = (at) => ['B', 'C', 'D'].map((letter) => Number(cell(book, 'Read first', `${letter}${at}`)));
    // Worked out by hand from the filed figures on 27 December 2026: the middle case is 118.75, 69% of it from the terminal value.
    expect(row(5)[1].toFixed(2)).toBe('118.75');
    expect(row(12)[1].toFixed(3)).toBe('0.689');
    expect(cell(book, 'Read first', 'C8')).toBe(185.55);
    for (const at of [5, 6, 7]) expect(row(at)).toEqual([...row(at)].sort((a, b) => a - b));
  });

  it('uses nothing filed after its date, and only annual and quarterly reports', () => {
    expect(facts.facts.every((row) => row.filed <= inputs.asOf && /^10-[KQ]/.test(row.form))).toBe(true);
    const [first, ...rest] = facts.facts;
    expect(() => buildWorkbook({ ...facts, facts: [{ ...first, filed: '2026-12-25' }, ...rest] }, inputs)).toThrow(/after the valuation date/);
  });
});

describe('other choices', () => {
  it('still agree with the sums, formula by formula', () => {
    const changed = buildWorkbook(facts, withMethod({ growthForEver: 0.025, taxRate: 0.21, marketExtra: 0.055 }));
    expect(changed.formulas).toBeGreaterThan(600);
    expect(changed.answers.cases[1].answer.eachShare.value).not.toBeCloseTo(118.75, 0);
  });

  it('growth for ever above the rate is refused in words, never as an error or a number', () => {
    const book = buildWorkbook(facts, withMethod({ growthForEver: 0.14, gridGrowth: [0.02, 0.14] }));
    for (const letter of ['B', 'C', 'D']) expect(cell(book, 'Read first', `${letter}5`)).toBe('Refused: growth is not below the rate');
  });
});

describe('a gap in the accounts', () => {
  it('names the debt it does not have, and leaves that company out of the middle', () => {
    const book = buildWorkbook(without('NVT', 'LongTermDebt'), inputs);
    const used = (one) => one.answers.ways[0].found[1].value;
    expect(book.answers.companies.NVT.toEbitda).toMatchObject({ value: null, why: 'missing' });
    expect(cell(book, 'Comparables', book.answers.companies.NVT.toEbitda.cell)).toBe('Missing: debt');
    expect(used(book)).toBeGreaterThan(used(buildWorkbook(facts, inputs)));
  });

  it('shows a line nobody filed as missing, not as nought', () => {
    const book = buildWorkbook(facts, inputs);
    expect(book.answers.now.financeLeases.value).toBeNull();
    expect(cell(book, 'Accounts', book.answers.now.financeLeases.cell)).toBe('Not in the data');
  });

  it('leaves out a multiple of a loss, and one of almost nothing', () => {
    const { CARR } = buildWorkbook(facts, inputs).answers.companies;
    expect([CARR.toEbitda.why, CARR.toProfit.why]).toEqual(['near_zero', 'not_positive']);
  });
});

describe('the formula checker', () => {
  const faults = (formula, value) => {
    const page = new Sheet('Page one', { widths: [10] });
    page.put('A1', 2);
    page.put('A2', 3);
    page.put('A3', 'Not in the data');
    page.calc('B1', formula, value);
    return checkFormulas([page]).wrong;
  };

  it.each([
    ['SUM(A1:A3)*2^2-1', 19],
    ['-A1^2', 4],
    ['QUARTILE(A1:A3,1)', 2.25],
    [`IF(ISNUMBER(A3),'Page one'!A1,"Missing: "&"debt")`, 'Missing: debt'],
    ['IF(A1>=A2,1/0,10%)', 0.1],
  ])('agrees that %s is %s', (formula, value) => {
    expect(faults(formula, value)).toEqual([]);
  });

  it.each([
    ['a different answer', 'A1+A2', 6, /comes to 5, the sums say 6/],
    ['words used as a number', 'A1+A3', 2, /is not a number/],
    ['dividing by nothing', 'A1/(A2-3)', 0, /divides by nothing/],
    ['a function it does not know', 'NPV(0.1,A1)', 2, /not one of the functions/],
  ])('stops on %s', (_, formula, value, says) => {
    expect(faults(formula, value).join()).toMatch(says);
  });
});

describe('keeping the facts', () => {
  const log = (...lines) => lines.map((line) => `read\tRead and print\t2026-12-27T00:00:00.0000000Z ${line}`).join('\n');
  const meta = 'META|asOf|2026-12-24|readOn|2026-12-27';
  const sales = (filed, form) => `FACT|VRT|us-gaap|${inputs.companies[0].sales}|USD|2025-01-01|2025-12-31|10229900000|${filed}|${form}|0001674101-26-000008`;

  it('keeps a figure as it was printed, and refuses one filed too late or from another kind of report', () => {
    expect(keepFacts(log(meta, sales('2026-02-13', '10-K')), inputs, '1').facts).toMatchObject([{ company: 'VRT', value: 10_229_900_000, filed: '2026-02-13' }]);
    expect(() => keepFacts(log(meta, sales('2026-12-25', '10-K')), inputs, '1')).toThrow(/filed 2026-12-25/);
    expect(() => keepFacts(log(meta, sales('2026-04-24', 'DEF 14A')), inputs, '1')).toThrow(/DEF 14A/);
    expect(() => keepFacts(log('META|asOf|2026-12-23|readOn|2026-12-27'), inputs, '1')).toThrow(/as of 2026-12-23/);
  });
});
