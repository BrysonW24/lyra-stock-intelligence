#!/usr/bin/env node
/**
 * Keeps the lines one valuation uses from what workers/valuation/read_accounts.py printed on GitHub.
 *
 *   gh run view <run> --log > read.log
 *   node scripts/valuation/keep-facts.mjs read.log <run>
 *
 * Reads the choices in lyra-modelling/valuation/vertiv.inputs.json, writes vertiv.facts.json beside it. Asks no one for
 * anything: a figure the read did not print is not in the file, and the workbook then says it is missing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FOLDER = fileURLToPath(new URL('../../lyra-modelling/valuation/', import.meta.url));

/** The subject's own accounts, beyond what every company in the comparison needs. */
export const SUBJECT_FLOWS = {
  beforeTax: 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', tax: 'IncomeTaxExpenseBenefit', operatingCash: 'NetCashProvidedByUsedInOperatingActivities',
  plant: 'PaymentsToAcquirePropertyPlantAndEquipment', software: 'PaymentsForSoftware', stockPay: 'ShareBasedCompensation', acquisitions: 'PaymentsToAcquireBusinessesNetOfCashAcquired',
};
export const SUBJECT_BALANCES = {
  receivables: 'AccountsReceivableNetCurrent', stock: 'InventoryNet', owedToSuppliers: 'AccountsPayableCurrent', paidAhead: 'ContractWithCustomerLiabilityCurrent', restricted: 'RestrictedCashAndCashEquivalentsAtCarryingValue',
  preferred: 'PreferredStockValue', financeLeases: 'FinanceLeaseLiability', operatingLeases: 'OperatingLeaseLiability', pensions: 'DefinedBenefitPlanAmountsRecognizedInBalanceSheet', owedForPurchases: 'BusinessCombinationContingentConsiderationLiability',
};
export const DILUTED = 'WeightedAverageNumberOfDilutedSharesOutstanding';

const day = (text) => Date.parse(`${text}T00:00:00Z`) / 86_400_000;
export const length = (row) => (row.start ? day(row.end) - day(row.start) : 0);
const yearsBefore = (date, years) => `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;

/** Year ends the workbook shows: six for the subject, so that the first of five has a year before it, and two for the others. */
export function yearEnds(company, subject) {
  return Array.from({ length: company.symbol === subject ? 6 : 2 }, (_, back) => yearsBefore(company.lastYearEnd, back));
}

function keep(inputs, rows) {
  return inputs.companies.flatMap((company) => {
    const subject = company.symbol === inputs.subject;
    const own = rows.filter((row) => row.company === company.symbol);
    const ends = new Set(yearEnds(company, inputs.subject));
    const parts = new Set([0, 1, 2].map((back) => yearsBefore(company.latest, back)));
    const flows = [company.sales, company.operatingProfit, company.beforeTax, company.interest, ...company.depreciation, company.netProfit, ...(subject ? Object.values(SUBJECT_FLOWS) : [])].filter(Boolean);
    const flow = (row) => {
      const long = length(row);
      if (long >= 330) return ends.has(row.end);
      const soFar = Math.round(day(row.end) - day(yearsBefore(company.lastYearEnd, Number(company.latest.slice(0, 4)) - Number(row.end.slice(0, 4)))));
      return parts.has(row.end) && (Math.abs(long + 1 - soFar) <= 3 || (subject && long <= 100 && row.end >= yearsBefore(company.latest, 1)));
    };
    const balances = [...company.debt, company.minorities, ...company.cash, 'FinanceLeaseLiability'];
    const latestOnly = (tag) => own.filter((row) => row.tag === tag && !row.start && row.end <= company.latest && (row.end === company.latest || row.end === company.lastYearEnd)).slice(-1);
    const kept = new Set();
    for (const tag of flows) for (const row of own) if (row.tag === tag && row.start && flow(row)) kept.add(row);
    for (const row of own) if (row.tag === DILUTED && row.start && (row.end === company.latest || ends.has(row.end)) && (length(row) <= 100 || (length(row) >= 330 && (subject || company.latest === company.lastYearEnd)))) kept.add(row);
    for (const tag of balances) latestOnly(tag).forEach((row) => kept.add(row));
    if (subject) for (const tag of [...Object.values(SUBJECT_BALANCES), ...company.debt, ...company.cash]) for (const row of own) if (row.tag === tag && !row.start && (ends.has(row.end) || row.end === company.latest)) kept.add(row);
    return own.filter((row) => kept.has(row));
  });
}

export function keepFacts(text, inputs, run) {
  const lines = text.split('\n').map((line) => line.replace(/^[^\t]*\t[^\t]*\t\uFEFF?[0-9T:.-]+Z /, '').split('|'));
  const of = (kind) => lines.filter((line) => line[0] === kind).map((line) => line.slice(1));
  const wanted = new Set(inputs.companies.map((company) => company.symbol));
  const meta = Object.fromEntries(of('META').flatMap(([a, b, c, d]) => [[a, b], [c, d]]));
  if (meta.asOf !== inputs.asOf) throw new Error(`the read is as of ${meta.asOf}, the inputs are as of ${inputs.asOf}`);
  const rows = of('FACT').filter(([company]) => wanted.has(company)).map(([company, , tag, unit, start, end, value, filed, form, accession]) => ({ company, tag, unit, start: start || null, end, value: Number(value), filed, form, accession }));
  const late = rows.find((row) => row.filed > inputs.asOf);
  if (late) throw new Error(`${late.company} ${late.tag} was filed ${late.filed}, after ${inputs.asOf}`);
  const other = rows.find((row) => !/^10-(K|Q|KT)(\/A)?$/.test(row.form));
  if (other) throw new Error(`${other.company} ${other.tag} comes from a ${other.form}, not from an annual or quarterly report`);
  return {
    about: 'Printed by the Valuation Read job on GitHub and kept by scripts/valuation/keep-facts.mjs. Never edited by hand.',
    run: `https://github.com/BrysonW24/lyra-stock-intelligence/actions/runs/${run}`,
    ...meta,
    companies: Object.fromEntries(of('COMPANY').filter(([symbol]) => wanted.has(symbol)).map(([symbol, cik, name]) => [symbol, { cik: Number(cik), name }])),
    prices: Object.fromEntries(of('PRICE').filter(([symbol]) => wanted.has(symbol)).map(([symbol, on, close, currency]) => [symbol, { day: on, close: Number(close), currency }])),
    betas: Object.fromEntries(of('BETA').filter(([symbol]) => wanted.has(symbol)).map(([symbol, start, end, found]) => [symbol, { start, end, ...JSON.parse(found) }])),
    rate: of('RATE').map(([name, on, percent]) => ({ name, day: on, percent: Number(percent) }))[0],
    facts: keep(inputs, rows),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [log, run] = process.argv.slice(2);
  if (!log || !/^\d+$/.test(run ?? '')) {
    console.error('usage: node scripts/valuation/keep-facts.mjs <log> <run number>');
    process.exit(2);
  }
  const inputs = JSON.parse(readFileSync(`${FOLDER}vertiv.inputs.json`, 'utf8'));
  const found = keepFacts(readFileSync(log, 'utf8'), inputs, run);
  const { facts, ...rest } = found;
  const body = `${JSON.stringify(rest, null, 2).slice(0, -2)},\n  "facts": [\n${facts.map((row) => `    ${JSON.stringify(row)}`).join(',\n')}\n  ]\n}\n`;
  writeFileSync(`${FOLDER}vertiv.facts.json`, body);
  console.log(`kept ${facts.length} facts for ${Object.keys(rest.companies).length} companies`);
}
