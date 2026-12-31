/**
 * Real figures for ten companies, three years each, and one that reports in euros. `company-periods.facts.json` is a cut of
 * SEC's public company facts, read on 31 Dec 2026: only the tags Lyra reads, for those years and the two before.
 * `company-debt.facts.json` is the same for eleven more companies, with their sales, profit and debt only.
 * A row there is [start, end, value, fiscal period, index into `filings`], and a filing is [accession, filed, form].
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CompanyFacts, FactRow } from '../../parse';

type Row = [start: string | null, end: string, val: number, fp: string, filing: number];
interface Cut { symbol: string; filings: [accn: string, filed: string, form: string][]; tags: Record<string, Record<string, Row[]>> }

const read = (name: string): unknown => JSON.parse(readFileSync(join(process.cwd(), 'src/lib/sec/__tests__/fixtures', name), 'utf8'));
const cutOf = (name: string) => (read(name) as { companies: Cut[] }).companies;
const companies = [...cutOf('company-periods.facts.json'), ...cutOf('company-debt.facts.json')];

function factsOf({ filings, tags }: Cut): CompanyFacts {
  const row = ([start, end, val, fp, filing]: Row): FactRow => {
    const [accn, filed, form] = filings[filing]!;
    return { ...(start ? { start } : {}), end, val, fp, accn, filed, form };
  };
  const concepts = Object.entries(tags).map(([tag, units]) =>
    [tag, { units: Object.fromEntries(Object.entries(units).map(([unit, rows]) => [unit, rows.map(row)] as const)) }] as const);
  return { facts: { 'us-gaap': Object.fromEntries(concepts) } };
}

export const COMPANY_FACTS: Record<string, CompanyFacts> = Object.fromEntries(companies.map((company) => [company.symbol, factsOf(company)]));

/** US$ millions, shares in millions, as printed. Null where the statement prints no such line. */
export interface PrintedPeriod {
  symbol: string;
  periodEnd: string;
  revenue: number;
  /** The year before, as printed beside it in the same report. */
  priorRevenue: number;
  grossProfit: number | null;
  operatingIncome: number;
  netIncome: number;
  operatingCash: number;
  capex: number;
  cash: number;
  longTermDebt: number | null;
  currentDebt: number | null;
  dilutedShares: number;
  priorDilutedShares: number;
  source: string;
  /** What a later report printed for the same year, where it changed. */
  later?: { revenue: number; operatingIncome: number; netIncome: number };
}

/**
 * The answer key: copied from the companies' own reports and results releases, not from SEC's data feed, by separate
 * agents that had not seen this reader. Each is as first printed for its year.
 */
export const PRINTED = read('company-periods.printed.json') as PrintedPeriod[];

/** What a balance sheet and its debt note print, in US$ millions. `leases` is what the two lines hold of finance leases. */
export interface PrintedDebt { symbol: string; periodEnd: string; later: number; due: number; leases?: number; source: string }

/** Copied from the companies' own reports and results releases by a separate agent, as `PRINTED` was. */
export const PRINTED_DEBT = read('company-debt.printed.json') as PrintedDebt[];

/** The day a period's own yearly report was filed. */
export function reportDay(symbol: string, periodEnd: string): string {
  const { filings } = companies.find((company) => company.symbol === symbol)!;
  return filings.filter(([, filed, form]) => /^(10-K|20-F)$/.test(form) && filed > periodEnd).map(([, filed]) => filed).sort()[0]!;
}
