/**
 * Twenty real quarters: what Lyra reads from SEC's data against what ten companies printed. The printed figures are the 10-Q
 * labels in `workers/filing_compare/labels.json`, read from the reports by a lane that built no reader and saw nothing Lyra
 * shows. `company-quarters.facts.json` is a cut of SEC's public company facts, read on 31 Dec 2026: only the tags Lyra reads,
 * as they stood when each report was filed. A row is [start, end, value, fiscal year, fiscal period, index into `filings`],
 * and a filing is [accession, filed, form].
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { days, knownBy, type CompanyFacts } from '../parse';
import { quarterlyFigures, type QuarterFigure } from '../quarters';

type Row = [start: string, end: string, val: number, fy: number, fp: string, filing: number];
interface Cut { name: string; report: string; filings: [accn: string, filed: string, form: string][]; tags: Record<string, Row[]> }
interface Label { accession: string; form: string; filed_on: string; period: string; figures_are_in: string; revenue: string; revenue_year_earlier: string; net_income: string; net_income_year_earlier: string }

const read = (path: string): unknown => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const { companies } = read('src/lib/sec/__tests__/fixtures/company-quarters.facts.json') as { companies: Cut[] };
const labels = (read('workers/filing_compare/labels.json') as { filings: Label[] }).filings.filter(({ form }) => form === '10-Q');

function factsOf({ filings, tags }: Cut): CompanyFacts {
  const concepts = Object.entries(tags).map(([tag, rows]) => {
    const USD = rows.map(([start, end, val, fy, fp, filing]) => {
      const [accn, filed, form] = filings[filing]!;
      return { start, end, val, fy, fp, accn, filed, form };
    });
    return [tag, { units: { USD } }] as const;
  });
  return { facts: { 'us-gaap': Object.fromEntries(concepts) } };
}

const reports = companies.map((company) => {
  const label = labels.find(({ accession }) => accession === company.report)!;
  const unit = { thousands: 1_000, millions: 1_000_000 }[label.figures_are_in]!;
  const printed = (words: string) => Number(words.replace(/,/g, '')) * unit;
  return { name: company.name, label, printed, facts: factsOf(company) };
});
const named = reports.map((report) => [`${report.name}, ${report.label.period}`, report] as const);

/** The figure on the newest report's footing. */
const newest = (figure: QuarterFigure | null | undefined) => (figure?.revisions?.length ? figure.revisions.at(-1)!.value : figure?.value);
const yearBefore = (facts: CompanyFacts, period: string) => quarterlyFigures(facts).find(({ periodEnd }) => Math.abs(days(periodEnd, period) - 364) <= 8);

describe('the twenty quarters', () => {
  it('are ten companies, with losses, and year ends that are not December', () => {
    expect(reports).toHaveLength(10);
    expect(reports.every(({ label }) => label)).toBe(true);
    expect(reports.flatMap(({ label }) => [label.net_income, label.net_income_year_earlier]).filter((words) => words.startsWith('-')).length).toBeGreaterThanOrEqual(3);
    expect(reports.filter(({ facts }) => quarterlyFigures(facts).at(-1)!.periodEnd.slice(5, 7) !== '09').length).toBeGreaterThanOrEqual(5);
  });

  it.each(named)('%s matches what the company printed', (_name, { facts, label, printed }) => {
    const quarter = quarterlyFigures(facts).at(-1)!;
    expect(quarter.periodEnd).toBe(label.period);
    expect(quarter.sales).toMatchObject({ value: printed(label.revenue), accession: label.accession, filed: label.filed_on });
    expect(quarter.netIncome).toMatchObject({ value: printed(label.net_income), accession: label.accession, filed: label.filed_on });
  });

  it.each(named)('%s: the same quarter a year earlier, as this report prints it', (_name, { facts, label, printed }) => {
    const ago = yearBefore(facts, label.period)!;
    expect(newest(ago.sales)).toBe(printed(label.revenue_year_earlier));
    expect(newest(ago.netIncome)).toBe(printed(label.net_income_year_earlier));
  });

  it.each(named)('%s is not known the day before its report is filed', (_name, { facts, label }) => {
    const before = quarterlyFigures(knownBy(facts, Date.parse(`${label.filed_on}T00:00:00Z`) - 86_400_000));
    expect(before.at(-1)!.periodEnd < label.period).toBe(true);
  });
});

it('keeps the profit CrowdStrike first reported apart from the one it printed a year later', () => {
  const { facts, label, printed } = reports.find(({ name }) => name.startsWith('CROWDSTRIKE'))!;
  const { netIncome } = yearBefore(facts, label.period)!;
  expect(netIncome!.value).not.toBe(printed(label.net_income_year_earlier));
  expect(netIncome!.revisions!.at(-1)!.value).toBe(printed(label.net_income_year_earlier));
  expect(netIncome!.revisions!.at(-1)!.filed > netIncome!.filed).toBe(true);
});
