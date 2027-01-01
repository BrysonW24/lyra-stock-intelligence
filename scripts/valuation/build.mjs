#!/usr/bin/env node
/**
 * Builds the Vertiv valuation workbook from three files and nothing else: the kept facts, the choices, and the one set of
 * sums in src/lib/valuation/sums.ts. The same files give the same bytes.
 *
 *   node scripts/valuation/build.mjs           writes lyra-modelling/valuation/vertiv-2026-12-24.xlsx and prints the answers
 *   node scripts/valuation/build.mjs --check   builds it again in memory and fails if the saved one differs
 *
 * Every calculated cell carries the number the sums gave and a formula a reader can follow. formulas.mjs works each formula
 * out again, and nothing is written when one does not come to the same number.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as sums from '../../src/lib/valuation/sums.ts';
import { checkFormulas } from './formulas.mjs';
import { DILUTED, FOLDER, SUBJECT_BALANCES, SUBJECT_FLOWS, length, yearEnds } from './keep-facts.mjs';
import { Sheet, columnName, serial, workbookFile } from './spreadsheet.mjs';

const NAVY = '102A43', GREY = '7B8794', BLUE = '0000FF', GREEN = '00703C', YELLOW = 'FFF7D6', PALE = 'EEF2F6';
const MONEY = '#,##0.0;(#,##0.0);0.0', SHARE = '$#,##0.00;($#,##0.00);$0.00', PERCENT = '0.0%;(0.0%);0.0%', TIMES = '0.0"x"', DAY = 'd mmm yyyy', PLAIN = '0.00';
const MISSING = 'Missing';
const NOTE = { color: GREY, indent: 1 };
/** What each kind of figure looks like. The same four words are written beside every line. */
const LOOK = { Fact: { color: BLUE }, Forecast: { color: BLUE, fill: YELLOW }, Assumption: { color: BLUE, fill: YELLOW }, Calculated: {}, Link: { color: GREEN }, Missing: { color: GREY, italic: true, align: 'right' } };
const NAMES = {
  RevenueFromContractWithCustomerExcludingAssessedTax: 'Sales', OperatingIncomeLoss: 'Operating profit', IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: 'Profit before tax', IncomeTaxExpenseBenefit: 'Tax',
  NetIncomeLoss: 'Net profit', DepreciationDepletionAndAmortization: 'Depreciation and amortisation', DepreciationAmortizationAndAccretionNet: 'Depreciation and amortisation', Depreciation: 'Depreciation', AmortizationOfIntangibleAssets: 'Amortisation',
  InterestExpense: 'Interest', InterestExpenseNonoperating: 'Interest', NetCashProvidedByUsedInOperatingActivities: 'Cash from trading', PaymentsToAcquirePropertyPlantAndEquipment: 'Spent on plant', PaymentsForSoftware: 'Spent on software',
  ShareBasedCompensation: 'Staff paid in shares', PaymentsToAcquireBusinessesNetOfCashAcquired: 'Spent on buying companies', [DILUTED]: 'Diluted shares, average', AccountsReceivableNetCurrent: 'Owed by customers', InventoryNet: 'Stock',
  AccountsPayableCurrent: 'Owed to suppliers', ContractWithCustomerLiabilityCurrent: 'Paid ahead by customers', RestrictedCashAndCashEquivalentsAtCarryingValue: 'Cash it cannot use freely', PreferredStockValue: 'Preferred shares', FinanceLeaseLiability: 'Finance leases',
  OperatingLeaseLiability: 'Operating leases', DefinedBenefitPlanAmountsRecognizedInBalanceSheet: 'Pensions owed', BusinessCombinationContingentConsiderationLiability: 'Still owed for companies bought', LongTermDebt: 'Long-term debt', LongTermDebtNoncurrent: 'Long-term debt, due later',
  DebtCurrent: 'Debt due within a year', ShortTermBorrowings: 'Short-term borrowing', LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities: 'Long-term debt and leases', MinorityInterest: 'Minority owners’ share', CashAndCashEquivalentsAtCarryingValue: 'Cash',
  CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents: 'Cash', CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations: 'Cash', ShortTermInvestments: 'Short-term investments',
  DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLossCurrent: 'Short-term bills held', AvailableForSaleSecuritiesDebtSecuritiesCurrent: 'Investments it can sell',
};
const WORDS = { not_positive: 'Left out: a loss', near_zero: 'Left out: profit too small', growth_not_below_rate: 'Refused: growth is not below the rate' };
const words = (sum) => sum.value ?? (sum.why === 'missing' ? `Missing: ${sum.missing.join(', ')}` : WORDS[sum.why] ?? `No answer: ${sum.why}`);
const yearsBefore = (date, years) => `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;
const million = (row) => row.value / 1e6;
const title = (text) => ({ value: text, style: { bold: true, size: 16, color: NAVY } });
const HEADER = { bold: true, color: 'FFFFFF', fill: NAVY };
const PART = { bold: true, color: NAVY, line: 'bottom' };

export function buildWorkbook(facts, inputs) {
  const { subject, method, asOf } = inputs;
  const companies = inputs.companies;
  const own = companies.find((company) => company.symbol === subject);
  const late = facts.facts.find((row) => row.filed > asOf);
  if (late) throw new Error(`${late.company} ${late.tag} was filed ${late.filed}, after the valuation date ${asOf}`);
  const sheets = [];
  const sheet = (name, shape) => (sheets.push(new Sheet(name, shape)), sheets.at(-1));
  const front = sheet('Read first', { widths: [40, 14, 14, 14, 4, 84] });
  const accounts = sheet('Accounts', { widths: [32, 11, 11, 11, 11, 11, 11, 14, 108], freeze: 'C5' });
  const rate = sheet('Rate', { widths: [44, 12, 14, 124] });
  const forecast = sheet('Forecast', { widths: [38, 12, 14, 13, 13, 13, 13, 13, 104], freeze: 'C4' });
  const grid = sheet('Grid', { widths: [22, 13, 13, 13, 13, 13, 40] });
  const peers = sheet('Comparables', { widths: [30, 11, ...companies.map(() => 17)], freeze: 'C5' });
  const gaps = sheet('Missing', { widths: [40, 16, 16, 90] });
  const prices = sheet('Prices', { widths: [22, 9, 12, 13, 11, 10, 14, 9, 13, 13, 28] });
  const list = sheet('Facts', { widths: [18, 34, 60, 13, 13, 15, 12, 13, 10, 12], freeze: 'A4' });

  // --- Facts: every figure from the accounts, once -------------------------------------------------
  const where = new Map();
  const id = (company, tag, start, end) => `${company}|${tag}|${start ?? ''}|${end}`;
  list.put('A1', ...Object.values(title('Every figure from the accounts')));
  list.put('A2', 'US$ millions, and millions of shares. Each is a fact: the newest report of that period filed by the valuation date. "Filing" opens it at the SEC.', { color: GREY });
  ['Company', 'What it is', 'The SEC’s name for it', 'From', 'To', 'Amount', 'Unit', 'Filed', 'Form', 'Source'].forEach((text, index) => list.put(`${columnName(index)}3`, text, { ...HEADER, align: index === 5 ? 'right' : undefined, indent: index === 6 ? 1 : undefined }));
  facts.facts.forEach((row, index) => {
    const at = index + 4, date = { format: DAY, align: 'left' };
    list.put(`A${at}`, companies.find((company) => company.symbol === row.company).name);
    list.put(`B${at}`, NAMES[row.tag] ?? row.tag);
    list.put(`C${at}`, row.tag, { color: GREY });
    list.put(`D${at}`, row.start ? serial(row.start) : 'On the day', row.start ? date : { color: GREY });
    list.put(`E${at}`, serial(row.end), date);
    const ref = list.put(`F${at}`, million(row), { ...LOOK.Fact, format: MONEY });
    list.put(`G${at}`, row.unit === 'shares' ? 'm shares' : 'US$ m', NOTE);
    list.put(`H${at}`, serial(row.filed), date);
    list.put(`I${at}`, row.form);
    list.put(`J${at}`, 'Filing', { color: BLUE, underline: true });
    list.link(`J${at}`, `https://www.sec.gov/Archives/edgar/data/${facts.companies[row.company].cik}/${row.accession.replace(/-/g, '')}/${row.accession}-index.htm`);
    where.set(id(row.company, row.tag, row.start, row.end), { value: million(row), ref, row });
  });
  const near = (a, b) => Math.abs(serial(a) - serial(b)) <= 3;
  const all = [...where.values()];
  const find = (company, tag, test) => all.find(({ row }) => row.company === company.symbol && row.tag === tag && test(row));
  const year = (company, tag, end) => find(company, tag, (row) => row.start && row.end === end && length(row) >= 330);
  const soFar = (company, tag, end) => find(company, tag, (row) => row.start && row.end === end && length(row) < 330 && near(row.start, yearsBefore(company.lastYearEnd, Number(company.latest.slice(0, 4)) - Number(end.slice(0, 4)))));
  const quarter = (company, tag, end) => find(company, tag, (row) => row.start && row.end === end && length(row) <= 100);
  const held = (company, tag, end = company.latest) => find(company, tag, (row) => !row.start && row.end === end);
  const newest = (company, tag) => held(company, tag) ?? held(company, tag, company.lastYearEnd);

  /** One item over the last twelve months: the value, and how the sheet works it out. `back` 1 is the twelve months before. */
  const months = (company, tag, back = 0) => {
    const last = yearsBefore(company.lastYearEnd, back), now = yearsBefore(company.latest, back);
    const whole = year(company, tag, last);
    if (last === now) return whole && { value: whole.value, formula: whole.ref };
    const part = soFar(company, tag, now), before = soFar(company, tag, yearsBefore(now, 1));
    const sum = sums.lastTwelveMonths(whole?.value, part?.value, before?.value);
    return sum.value === null ? undefined : { value: sum.value, formula: `${whole.ref}+${part.ref}-${before.ref}` };
  };
  const together = (items) => (items.length && items.every(Boolean) ? { value: items.reduce((total, item) => total + item.value, 0), formula: items.map((item) => item.formula ?? item.ref).join('+') } : undefined);
  /** Puts a figure that comes straight from the facts, or says it is not there. */
  const show = (page, ref, found, format = MONEY, style = {}) => (found ? page.calc(ref, found.formula ?? found.ref, found.value, { ...LOOK.Link, format, ...style }) : page.put(ref, MISSING, LOOK.Missing));
  const kind = (page, row, text) => page.put(`B${row}`, text, { color: GREY });

  // --- Prices --------------------------------------------------------------------------------------
  prices.put('A1', ...Object.values(title('Prices, how each share moves, and the safe rate')));
  prices.put('A2', 'Closing prices from Yahoo Finance, adjusted for splits and not for dividends. Beta is worked out from each week’s last close beside the S&P 500’s.', { color: GREY });
  ['Company', 'Symbol', 'Close', 'Day', 'Currency', 'Beta', 'Give or take', 'Weeks', 'From', 'To', 'Kind'].forEach((text, index) => prices.put(`${columnName(index)}4`, text, { ...HEADER, align: index > 1 && index < 10 && index !== 4 ? 'right' : undefined, indent: index === 4 || index === 10 ? 1 : undefined }));
  const price = {}, beta = {};
  companies.forEach((company, index) => {
    const at = index + 5, close = facts.prices[company.symbol], moves = facts.betas[company.symbol];
    prices.put(`A${at}`, company.name);
    prices.put(`B${at}`, company.symbol);
    price[company.symbol] = { value: close.close, ref: prices.put(`C${at}`, close.close, { ...LOOK.Fact, format: SHARE }) };
    prices.put(`D${at}`, serial(close.day), { format: DAY, align: 'right' });
    prices.put(`E${at}`, close.currency, { indent: 1 });
    beta[company.symbol] = { value: moves.beta, ref: prices.put(`F${at}`, moves.beta, { format: PLAIN }) };
    prices.put(`G${at}`, moves.standardError, { format: PLAIN });
    prices.put(`H${at}`, moves.weeks, { format: '0' });
    prices.put(`I${at}`, serial(moves.start), { format: DAY });
    prices.put(`J${at}`, serial(moves.end), { format: DAY });
    prices.put(`K${at}`, 'Price a fact, beta calculated', NOTE);
  });
  const under = companies.length + 6;
  prices.put(`A${under}`, facts.rate.name);
  const safe = { value: facts.rate.percent / 100, ref: prices.put(`C${under}`, facts.rate.percent / 100, { ...LOOK.Fact, format: '0.00%' }) };
  prices.put(`D${under}`, serial(facts.rate.day), { format: DAY, align: 'right' });
  prices.put(`E${under}`, 'Fact. The yield the US Treasury published for that day.', NOTE);

  // --- Accounts ------------------------------------------------------------------------------------
  const ends = yearEnds(own, subject).reverse();
  const shown = ends.slice(1);
  const columns = [...shown.map((end, index) => ({ end, letter: columnName(index + 2) })), { months: true, letter: 'H' }];
  accounts.put('A1', ...Object.values(title('Vertiv: five years of accounts')));
  accounts.put('A2', 'US$ millions unless it says otherwise. Green figures come from the Facts sheet, where each has its filing. Black ones are worked out here.', { color: GREY });
  ['', 'Kind', ...shown.map((end) => end.slice(0, 4)), '12 months to', 'What to know'].forEach((text, index) => accounts.put(`${columnName(index)}3`, text, { ...HEADER, align: index > 1 && index < 8 ? 'right' : undefined, indent: index === 8 ? 1 : undefined }));
  ['', '', ...shown.map(() => '31 Dec'), '30 Sep 2026', ''].forEach((text, index) => accounts.put(`${columnName(index)}4`, text, { ...HEADER, bold: false, align: index > 1 && index < 8 ? 'right' : undefined }));
  const book = {};
  let at = 5;
  const part = (text) => {
    at++;
    for (const letter of 'ABCDEFGHI') accounts.put(`${letter}${at}`, letter === 'A' ? text : '', PART);
    at++;
  };
  const factLine = (key, label, tag, { note = '', format = MONEY, balance = false } = {}) => {
    accounts.put(`A${at}`, label);
    kind(accounts, at, 'Fact');
    book[key] = columns.map(({ end, months: recent, letter }) => {
      const found = balance ? held(own, tag, recent ? own.latest : end) : recent ? (tag === DILUTED ? quarter(own, tag, own.latest) : months(own, tag)) : year(own, tag, end);
      show(accounts, `${letter}${at}`, found, format);
      return { value: found?.value ?? null, ref: accounts.at(`${letter}${at}`), cell: `${letter}${at}` };
    });
    accounts.put(`I${at}`, note, NOTE);
    at++;
  };
  const sumLine = (key, label, work, { note = '', format = MONEY, bold = false } = {}) => {
    accounts.put(`A${at}`, label, { bold });
    kind(accounts, at, 'Calculated');
    book[key] = columns.map(({ letter }, index) => {
      const { sum, formula } = work((name) => book[name][index], index);
      accounts.calc(`${letter}${at}`, formula, words(sum), { format, bold, ...(sum.value === null ? LOOK.Missing : {}) });
      return { value: sum.value, ref: accounts.at(`${letter}${at}`), cell: `${letter}${at}` };
    });
    accounts.put(`I${at}`, note, NOTE);
    at++;
  };
  const margin = (figure, whole) => (get) => ({ sum: sums.partOf(get(figure).value, get(whole).value), formula: `${get(figure).cell}/${get(whole).cell}` });
  part('What it sold and kept');
  factLine('sales', 'Sales', own.sales);
  const salesBefore = [year(own, own.sales, ends[0]), months(own, own.sales, 1)];
  sumLine('growth', 'Growth on the year before', (get, index) => {
    const before = index === 0 ? salesBefore[0] : index === 5 ? salesBefore[1] : book.sales[index - 1];
    return { sum: sums.change(before.value, get('sales').value), formula: `${get('sales').cell}/${index === 0 ? before.ref : index === 5 ? `(${before.formula})` : before.cell}-1` };
  }, { format: PERCENT, note: 'The last column is beside the twelve months to September 2025. Part of the growth was bought: see "Spent on buying companies".' });
  factLine('operatingProfit', 'Operating profit', own.operatingProfit);
  sumLine('margin', 'Kept from each $1 of sales', margin('operatingProfit', 'sales'), { format: PERCENT, note: 'Operating profit as a part of sales: the margin.' });
  factLine('depreciation', 'Depreciation and amortisation', own.depreciation[0], { note: 'Wear on what it owns, and the cost of companies bought spread over years. No cash leaves.' });
  sumLine('ebitda', 'EBITDA', (get) => ({ sum: sums.ebitda(get('operatingProfit').value, get('depreciation').value), formula: `${get('operatingProfit').cell}+${get('depreciation').cell}` }), { bold: true, note: 'Operating profit with that wear added back. Pay in shares is not added back: it is a real cost.' });
  factLine('beforeTax', 'Profit before tax', SUBJECT_FLOWS.beforeTax);
  factLine('tax', 'Tax', SUBJECT_FLOWS.tax);
  sumLine('taxRate', 'Tax as a part of profit', margin('tax', 'beforeTax'), { format: PERCENT });
  factLine('netProfit', 'Net profit', own.netProfit);
  factLine('shares', 'Diluted shares, millions', DILUTED, { note: 'The average for the year. The last column is the average for July to September 2026, the newest count there is.' });
  sumLine('profitAShare', 'Net profit for each share, US$', (get) => ({ sum: sums.profitAShare(get('netProfit').value, get('shares').value), formula: `${get('netProfit').cell}/${get('shares').cell}` }), { format: SHARE });
  part('The cash');
  factLine('operatingCash', 'Cash from trading', SUBJECT_FLOWS.operatingCash);
  factLine('plant', 'Spent on plant', SUBJECT_FLOWS.plant);
  factLine('software', 'Spent on software', SUBJECT_FLOWS.software);
  sumLine('spent', 'Both, as a part of sales', (get) => ({ sum: sums.partOf(get('plant').value + get('software').value, get('sales').value), formula: `(${get('plant').cell}+${get('software').cell})/${get('sales').cell}` }), { format: PERCENT });
  sumLine('left', 'Cash left after that', (get) => ({ sum: sums.cashAfterSpending(get('operatingCash').value, get('plant').value, get('software').value), formula: `${get('operatingCash').cell}-${get('plant').cell}-${get('software').cell}` }), { bold: true, note: 'The last twelve months are lifted by customers paying ahead: see the next part.' });
  factLine('stockPay', 'Staff paid in shares', SUBJECT_FLOWS.stockPay);
  factLine('acquisitions', 'Spent on buying companies', SUBJECT_FLOWS.acquisitions, { note: 'Not in the forecast: it buys no more companies, and gets no growth from buying them.' });
  part('Money tied up in trading, on the last day');
  for (const [key, label] of [['receivables', 'Owed by customers'], ['stock', 'Stock'], ['owedToSuppliers', 'Owed to suppliers'], ['paidAhead', 'Paid ahead by customers']]) factLine(key, label, SUBJECT_BALANCES[key], { balance: true });
  sumLine('working', 'Tied up: working capital', (get) => ({ sum: sums.workingCapital({ receivables: get('receivables').value, stock: get('stock').value, owedToSuppliers: get('owedToSuppliers').value, paidAhead: get('paidAhead').value }), formula: `${get('receivables').cell}+${get('stock').cell}-${get('owedToSuppliers').cell}-${get('paidAhead').cell}` }), { bold: true, note: 'Stock and unpaid bills, less what suppliers and customers have lent it.' });
  sumLine('workingPart', 'As a part of sales', margin('working', 'sales'), { format: PERCENT, note: 'Customers now pay so far ahead that it needs almost no money of its own to trade. If that unwinds, cash leaves.' });
  part('What it holds and owes, on the last day');
  factLine('cash', 'Cash', own.cash[0], { balance: true });
  factLine('bills', 'Short-term bills held', own.cash[1], { balance: true });
  factLine('debt', 'Debt', own.debt[0], { balance: true });
  factLine('preferred', 'Preferred shares', SUBJECT_BALANCES.preferred, { balance: true });
  factLine('financeLeases', 'Finance leases', SUBJECT_BALANCES.financeLeases, { balance: true, note: 'It files no figure for these, so none is counted: see Missing.' });
  factLine('minorities', 'Minority owners’ share', own.minorities, { balance: true, note: 'It files no figure for this, so none is counted: see Missing.' });
  sumLine('netDebt', 'Net debt', (get) => ({ sum: sums.netDebt({ debt: get('debt').value, leases: 0, preferred: get('preferred').value, minorities: 0, cash: get('cash').value === null || (get('bills').value === null) ? get('cash').value : get('cash').value + get('bills').value }), formula: `${get('debt').cell}+${get('preferred').cell}-SUM(${get('cash').cell}:${get('bills').cell})` }), { bold: true, note: 'Debt and preferred shares, less cash and bills. In brackets when it holds more than it owes.' });
  const now = Object.fromEntries(Object.entries(book).map(([key, cells]) => [key, cells[5]]));

  // --- Rate ----------------------------------------------------------------------------------------
  rate.put('A1', ...Object.values(title('The discount rate')));
  rate.put('A2', 'What people who fund Vertiv would ask for in a year. A higher rate makes later cash worth less today.', { color: GREY });
  ['', 'Kind', '', 'Where it comes from'].forEach((text, index) => rate.put(`${columnName(index)}3`, text, { ...HEADER, indent: index === 3 ? 1 : undefined }));
  const r = {};
  let line = 4;
  const rateLine = (key, label, what, value, formula, format, note, bold) => {
    rate.put(`A${line}`, label, { bold });
    kind(rate, line, what);
    const cell = `C${line}`;
    if (formula) rate.calc(cell, formula, typeof value === 'number' ? value : words(value), { ...(what === 'Calculated' ? {} : LOOK.Link), format, bold });
    else rate.put(cell, value, { ...LOOK[what], format });
    rate.put(`D${line}`, note, NOTE);
    r[key] = { value: typeof value === 'number' ? value : value.value, cell, ref: rate.at(cell) };
    line++;
  };
  rateLine('safe', 'Safe rate', 'Fact', safe.value, safe.ref, '0.00%', `The ${facts.rate.name} yield on the valuation date.`);
  rateLine('beta', 'Beta, as measured', 'Calculated', beta[subject].value, beta[subject].ref, PLAIN, 'How far the share moved for each 1% the market did, over two years of weekly closes. It could easily be 0.6 either way.');
  rateLine('weight', 'Weight on what was measured', 'Assumption', method.betaWeight, null, '0%', method.betaWeightWhy);
  rateLine('used', 'Beta used', 'Calculated', sums.settledBeta(r.beta.value, r.weight.value), `${r.beta.cell}*${r.weight.cell}+1-${r.weight.cell}`, PLAIN, '');
  rateLine('extra', 'What shares pay above the safe rate', 'Assumption', method.marketExtra, null, '0.00%', method.marketExtraWhy);
  rateLine('equityCost', 'What a shareholder asks for', 'Calculated', sums.costOfEquity({ safeRate: r.safe.value, beta: r.used.value, marketExtra: r.extra.value }), `${r.safe.cell}+${r.used.cell}*${r.extra.cell}`, PERCENT, 'The safe rate, plus the beta times that extra.', true);
  line++;
  rateLine('debtExtra', 'What a lender asks for above the safe rate', 'Assumption', method.debtExtra, null, '0.00%', method.debtExtraWhy);
  rateLine('debtCost', 'What a lender asks for', 'Calculated', r.safe.value + r.debtExtra.value, `${r.safe.cell}+${r.debtExtra.cell}`, PERCENT, 'Before tax. Interest lowers the tax bill, which the last line counts.');
  rateLine('taxRate', 'Tax rate', 'Assumption', method.taxRate, null, PERCENT, method.taxRateWhy);
  line++;
  rateLine('price', 'Price of a share, US$', 'Fact', price[subject].value, price[subject].ref, SHARE, 'The close on 24 December 2026.');
  rateLine('shares', 'Diluted shares, millions', 'Fact', now.shares.value, now.shares.ref, MONEY, 'The average for July to September 2026.');
  rateLine('market', 'All the shares at that price', 'Calculated', sums.marketValue(r.price.value, r.shares.value), `${r.price.cell}*${r.shares.cell}`, MONEY, 'US$ millions.');
  rateLine('debt', 'Debt', 'Fact', now.debt.value, now.debt.ref, MONEY, 'US$ millions, on 30 September 2026, at the value in the accounts.');
  rateLine('sharesPart', 'Part of its funding that is shares', 'Calculated', sums.partOf(r.market.value, r.market.value + r.debt.value), `${r.market.cell}/(${r.market.cell}+${r.debt.cell})`, PERCENT, '');
  rateLine('wacc', 'Discount rate (WACC)', 'Calculated', sums.wacc({ equity: r.market.value, debt: r.debt.value, costOfEquity: r.equityCost.value, costOfDebt: r.debtCost.value, taxRate: r.taxRate.value }), `${r.sharesPart.cell}*${r.equityCost.cell}+(1-${r.sharesPart.cell})*${r.debtCost.cell}*(1-${r.taxRate.cell})`, PERCENT, 'The two together, by how much of each it uses.', true);
  line++;
  const counted = companies.filter((company) => company.counted);
  const countedRows = counted.map((company) => companies.indexOf(company) + 5);
  rateLine('peerBeta', 'The middle beta of the companies like it', 'Calculated', sums.partWay(counted.map((company) => beta[company.symbol].value), 0.5), `MEDIAN(Prices!F${countedRows[0]}:F${countedRows.at(-1)})`, PLAIN, 'For comparison only. Vertiv’s share has moved far more than theirs.');
  rateLine('peerEquity', 'What a shareholder would ask for with that beta', 'Calculated', sums.costOfEquity({ safeRate: r.safe.value, beta: r.peerBeta.value, marketExtra: r.extra.value }), `${r.safe.cell}+${r.peerBeta.cell}*${r.extra.cell}`, PERCENT, '');
  rateLine('peerWacc', 'The discount rate with that beta', 'Calculated', sums.wacc({ equity: r.market.value, debt: r.debt.value, costOfEquity: r.peerEquity.value, costOfDebt: r.debtCost.value, taxRate: r.taxRate.value }), `${r.sharesPart.cell}*${r.peerEquity.cell}+(1-${r.sharesPart.cell})*${r.debtCost.cell}*(1-${r.taxRate.cell})`, PERCENT, 'Which beta to believe is the largest single choice here. The Grid sheet shows what it does to the answer.');

  // --- Forecast ------------------------------------------------------------------------------------
  forecast.put('A1', ...Object.values(title('Three forecasts, and what each is worth today')));
  forecast.put('A2', 'US$ millions unless it says otherwise. Yellow cells are choices: change one and the rest follows. No case is called the likely one.', { color: GREY });
  ['', 'Kind', '12 months to', ...method.yearsEnding.map(() => '12 months to'), 'Why'].forEach((text, index) => forecast.put(`${columnName(index)}3`, text, { ...HEADER, align: index > 1 && index < 8 ? 'right' : undefined, indent: index === 8 ? 1 : undefined }));
  const f = {};
  line = 5;
  const common = (key, label, what, value, formula, format, note) => {
    forecast.put(`A${line}`, label);
    kind(forecast, line, what);
    const cell = `C${line}`;
    if (formula) forecast.calc(cell, formula, value, { ...(formula.includes('!') ? LOOK.Link : {}), format });
    else forecast.put(cell, value, { ...LOOK[what], format });
    forecast.put(`D${line}`, note, NOTE);
    f[key] = { value, cell, ref: forecast.at(cell) };
    line++;
  };
  forecast.put('A4', 'The same in every case', PART);
  common('asOf', 'Valued on', 'Assumption', serial(asOf), null, DAY, 'The last US session before Christmas. Nothing filed later is used.');
  common('middle', 'Middle of the first forecast year', 'Assumption', serial(method.firstYearMiddle), null, DAY, 'Cash arrives all through a year, so each year counts from its middle.');
  common('first', 'Years until then', 'Calculated', (f.middle.value - f.asOf.value) / 365, `(${f.middle.cell}-${f.asOf.cell})/365`, PLAIN, '');
  common('rate', 'Discount rate (WACC)', 'Calculated', r.wacc.value, r.wacc.ref, PERCENT, 'From the Rate sheet.');
  common('growth', 'Growth for ever after', 'Assumption', method.growthForEver, null, PERCENT, method.growthForEverWhy);
  common('taxRate', 'Tax rate', 'Assumption', r.taxRate.value, r.taxRate.ref, PERCENT, 'From the Rate sheet.');
  common('netDebt', 'Net debt', 'Calculated', now.netDebt.value, now.netDebt.ref, MONEY, 'On 30 September 2026, from the Accounts sheet. The forecast starts the next day.');
  common('shares', 'Diluted shares, millions', 'Fact', now.shares.value, now.shares.ref, MONEY, 'The average for July to September 2026.');
  common('price', 'Price of a share, US$', 'Fact', price[subject].value, price[subject].ref, SHARE, 'The close on 24 December 2026.');
  const LETTERS = ['D', 'E', 'F', 'G', 'H'];
  const lock = (cell) => cell.replace(/([A-Z]+)(\d+)/, '$$$1$$$2');
  const cases = inputs.cases.map((plan) => {
    line++;
    for (const letter of 'ABCDEFGHI') forecast.put(`${letter}${line}`, letter === 'A' ? `${plan.name} case` : letter === 'C' ? 'Sep 2026' : LETTERS.includes(letter) ? method.yearsEnding[LETTERS.indexOf(letter)] : '', { ...PART, align: letter > 'B' && letter < 'I' ? 'right' : undefined });
    line++;
    forecast.words(line, 'A', 'I', plan.says, { italic: true });
    line++;
    const years = [];
    let before = { sales: now.sales.value, workingCapital: now.working.value };
    plan.growth.forEach((growth, index) => {
      const ahead = sums.yearAhead(before, { growth, margin: plan.margin[index], taxRate: f.taxRate.value, depreciation: plan.depreciation[index], capitalSpending: plan.capitalSpending[index], workingCapital: plan.workingCapital[index] });
      years.push(ahead);
      before = { sales: ahead.sales.value, workingCapital: ahead.workingCapital.value };
    });
    const row = {};
    const names = ['growth', 'sales', 'margin', 'profit', 'depreciationPart', 'depreciation', 'spendingPart', 'spending', 'workingPart', 'working', 'cash', 'away', 'today'];
    names.forEach((name, index) => (row[name] = line + index));
    const put = (name, label, what, last, note, format, { choice, sum, bold } = {}) => {
      const y = row[name];
      forecast.put(`A${y}`, label, { bold });
      kind(forecast, y, what);
      if (last) forecast.calc(`C${y}`, last.ref, last.value, { ...LOOK.Link, format });
      LETTERS.forEach((letter, index) => {
        if (choice) forecast.put(`${letter}${y}`, choice[index], { ...LOOK[what], format });
        else {
          const [value, formula] = sum(index, letter, index ? LETTERS[index - 1] : 'C');
          forecast.calc(`${letter}${y}`, formula, value, { format, bold });
        }
      });
      forecast.put(`I${y}`, note, NOTE);
    };
    put('growth', 'Sales growth', 'Forecast', now.growth, 'Four quarters like the latest one would already be about 32% above the last twelve months.', PERCENT, { choice: plan.growth });
    put('sales', 'Sales', 'Calculated', now.sales, '', MONEY, { sum: (index, letter, left) => [years[index].sales.value, `${left}${row.sales}*(1+${letter}${row.growth})`] });
    put('margin', 'Operating profit from each $1', 'Forecast', now.margin, 'July to September 2026 was 22.8%. The counted companies keep between 14% and 20%, leaving out Carrier’s loss.', PERCENT, { choice: plan.margin });
    put('profit', 'Operating profit', 'Calculated', now.operatingProfit, '', MONEY, { sum: (index, letter) => [years[index].operatingProfit.value, `${letter}${row.sales}*${letter}${row.margin}`] });
    put('depreciationPart', 'Depreciation, as a part of sales', 'Assumption', null, '3.2% over the last twelve months. It falls as the cost of companies already bought runs off.', PERCENT, { choice: plan.depreciation });
    put('depreciation', 'Depreciation', 'Calculated', now.depreciation, '', MONEY, { sum: (index, letter) => [years[index].depreciation.value, `${letter}${row.sales}*${letter}${row.depreciationPart}`] });
    put('spendingPart', 'Plant and software, as a part of sales', 'Assumption', now.spent, 'Kept a little above depreciation in the end, since a company that grows for ever needs more plant.', PERCENT, { choice: plan.capitalSpending });
    put('spending', 'Plant and software', 'Calculated', null, '', MONEY, { sum: (index, letter) => [years[index].capitalSpending.value, `${letter}${row.sales}*${letter}${row.spendingPart}`] });
    put('workingPart', 'Working capital, as a part of sales', 'Assumption', now.workingPart, 'Between 10% and 24% at each year end from 2021 to 2025. How far it goes back is a large choice.', PERCENT, { choice: plan.workingCapital });
    put('working', 'Working capital', 'Calculated', now.working, '', MONEY, { sum: (index, letter) => [years[index].workingCapital.value, `${letter}${row.sales}*${letter}${row.workingPart}`] });
    put('cash', 'Free cash flow', 'Calculated', null, 'Operating profit after tax, plus depreciation, less plant and software, less the rise in working capital.', MONEY, { bold: true, sum: (index, letter, left) => [years[index].freeCashFlow.value, `${letter}${row.profit}*(1-${lock(f.taxRate.cell)})+${letter}${row.depreciation}-${letter}${row.spending}-(${letter}${row.working}-${left}${row.working})`] });
    put('away', 'Years from now', 'Calculated', null, '', PLAIN, { sum: (index, letter, left) => [f.first.value + index, index ? `${left}${row.away}+1` : f.first.cell] });
    put('today', 'Worth today', 'Calculated', null, '', MONEY, { sum: (index, letter) => [sums.today(years[index].freeCashFlow.value, f.rate.value, f.first.value + index).value, `${letter}${row.cash}/(1+${lock(f.rate.cell)})^${letter}${row.away}`] });
    line = row.today + 1;
    const cashFlows = years.map((ahead) => ahead.freeCashFlow.value);
    const answer = sums.cashFlowValue({ cashFlows, rate: f.rate.value, growth: f.growth.value, netDebt: f.netDebt.value, dilutedShares: f.shares.value, first: f.first.value });
    const end = {};
    /** A step that has no answer hands its reason on, so the sheet shows words and never an error. */
    const after = (cell, formula) => `IF(ISNUMBER(${cell}),${formula},${cell})`;
    const last = (key, label, sum, formula, format, note = '', bold = false) => {
      forecast.put(`A${line}`, label, { bold });
      kind(forecast, line, key === 'price' ? 'Fact' : 'Calculated');
      forecast.calc(`C${line}`, formula, words(sum), { format, bold, ...(key === 'share' ? { line: 'top' } : {}) });
      forecast.put(`D${line}`, note, NOTE);
      end[key] = { value: sum.value, shown: words(sum), cell: `C${line}`, ref: forecast.at(`C${line}`) };
      line++;
    };
    last('years', 'The five years, worth today', answer.years, `SUM(D${row.today}:H${row.today})`, MONEY);
    last('terminal', 'Every year after, as one amount', answer.terminal, `IF(${f.growth.cell}>=${f.rate.cell},"${WORDS.growth_not_below_rate}",IF(H${row.cash}<=0,"${WORDS.not_positive}",H${row.cash}*(1+${f.growth.cell})/(${f.rate.cell}-${f.growth.cell})))`, MONEY, 'Terminal value, at the last forecast year.');
    last('terminalToday', 'That amount, worth today', answer.terminalToday, after(end.terminal.cell, `${end.terminal.cell}/(1+${f.rate.cell})^H${row.away}`), MONEY);
    last('whole', 'The whole company', answer.enterpriseValue, after(end.terminalToday.cell, `${end.years.cell}+${end.terminalToday.cell}`), MONEY, 'Enterprise value.');
    last('terminalShare', 'Part of it from years nobody forecast', answer.terminalShare, after(end.whole.cell, `${end.terminalToday.cell}/${end.whole.cell}`), PERCENT, 'The terminal value’s share.');
    last('equity', 'Left for shareholders', answer.equity, after(end.whole.cell, `${end.whole.cell}-${f.netDebt.cell}`), MONEY, 'The whole company less net debt.');
    last('share', 'For each diluted share, US$', answer.eachShare, after(end.equity.cell, `IF(${end.equity.cell}<=0,"${WORDS.not_positive}",${end.equity.cell}/${f.shares.cell})`), SHARE, '', true);
    last('price', 'Price on 24 December 2026, US$', { value: f.price.value }, f.price.cell, SHARE);
    return { plan, row, cashFlows, end, answer };
  });

  // --- Grid ----------------------------------------------------------------------------------------
  const middle = cases[1];
  const valueAt = (cashFlows, w, g) => sums.cashFlowValue({ cashFlows, rate: w, growth: g, netDebt: f.netDebt.value, dilutedShares: f.shares.value, first: f.first.value }).eachShare;
  const valueFormula = (row, w, g) => {
    const cell = (letter, name) => forecast.at(`$${letter}$${row[name]}`);
    const years = LETTERS.map((letter) => `${cell(letter, 'cash')}/(1+${w})^${cell(letter, 'away')}`).join('+');
    return `IF(${g}>=${w},"${WORDS.growth_not_below_rate}",(${years}+${cell('H', 'cash')}*(1+${g})/(${w}-${g})/(1+${w})^${cell('H', 'away')}-${forecast.at(lock(f.netDebt.cell))})/${forecast.at(lock(f.shares.cell))})`;
  };
  grid.put('A1', ...Object.values(title('What the rate and the growth do to the answer')));
  grid.put('A2', 'US$ for each diluted share. Every cell works the whole sum out again.', { color: GREY });
  grid.put('A4', 'Middle case', { ...PART });
  grid.put('B4', 'Growth for ever after the fifth year', { color: GREY });
  grid.put('A5', 'Discount rate', HEADER);
  method.gridGrowth.forEach((growth, index) => grid.put(`${columnName(index + 1)}5`, growth, { ...HEADER, format: PERCENT, align: 'right' }));
  const gridValues = method.gridRates.map((step, index) => {
    const y = index + 6, w = f.rate.value + step;
    grid.calc(`A${y}`, `${forecast.at(f.rate.cell)}${step < 0 ? '-' : '+'}${Math.abs(step)}`, w, { bold: true, format: PERCENT, fill: step === 0 ? PALE : undefined, align: 'left' });
    return method.gridGrowth.map((growth, column) => {
      const letter = columnName(column + 1), sum = valueAt(middle.cashFlows, w, growth);
      grid.calc(`${letter}${y}`, valueFormula(middle.row, `$A${y}`, `${letter}$5`), words(sum), { format: SHARE, fill: step === 0 || growth === f.growth.value ? PALE : undefined, bold: step === 0 && growth === f.growth.value });
      return words(sum);
    });
  });
  const second = method.gridRates.length + 8;
  grid.put(`A${second}`, 'Each case at each rate', PART);
  grid.put(`B${second}`, 'With the growth for ever used in the Forecast sheet', { color: GREY });
  ['Discount rate', ...cases.map(({ plan }) => plan.name), 'Price'].forEach((text, index) => grid.put(`${columnName(index)}${second + 1}`, text, { ...HEADER, align: index ? 'right' : undefined }));
  method.gridRates.forEach((step, index) => {
    const y = second + 2 + index, w = f.rate.value + step;
    grid.calc(`A${y}`, `A${index + 6}`, w, { bold: true, format: PERCENT, fill: step === 0 ? PALE : undefined, align: 'left' });
    cases.forEach(({ cashFlows, row }, column) => grid.calc(`${columnName(column + 1)}${y}`, valueFormula(row, `$A${y}`, forecast.at(lock(f.growth.cell))), words(valueAt(cashFlows, w, f.growth.value)), { format: SHARE, fill: step === 0 ? PALE : undefined }));
    grid.calc(`E${y}`, f.price.ref, f.price.value, { ...LOOK.Link, format: SHARE });
  });
  const foot = second + method.gridRates.length + 3;
  grid.calc(`A${foot}`, r.peerWacc.ref, r.peerWacc.value, { ...LOOK.Link, bold: true, format: PERCENT, align: 'left', line: 'top' });
  const likeThem = cases.map(({ cashFlows, row }, column) => {
    const ref = `${columnName(column + 1)}${foot}`, sum = valueAt(cashFlows, r.peerWacc.value, f.growth.value);
    grid.calc(ref, valueFormula(row, `$A${foot}`, forecast.at(lock(f.growth.cell))), words(sum), { format: SHARE, bold: true, line: 'top' });
    return { value: words(sum), ref: grid.at(ref) };
  });
  grid.calc(`E${foot}`, f.price.ref, f.price.value, { ...LOOK.Link, format: SHARE, line: 'top' });
  grid.put(`F${foot}`, 'The rate with the middle beta of the companies like it', NOTE);
  grid.words(foot + 2, 'A', 'G', 'The shaded row is the rate from the Rate sheet. The last row is the same three forecasts at the rate its peers would have. Nothing about Vertiv’s business differs between the two rows: only which beta is believed.', { color: GREY });

  // --- Comparables ---------------------------------------------------------------------------------
  const letterOf = (company) => columnName(companies.indexOf(company) + 2);
  peers.put('A1', ...Object.values(title('What the market pays for companies like it')));
  peers.put('A2', 'US$ millions unless it says otherwise, over the last twelve months each has reported. Companies were chosen by what they sell, before any multiple was worked out. The reasons are below the table.', { color: GREY });
  ['', 'Kind', ...companies.map((company) => company.name)].forEach((text, index) => peers.put(`${columnName(index)}3`, text, { ...HEADER, align: index > 1 ? 'right' : undefined }));
  ['', '', ...companies.map((company) => (company === own ? 'The company' : company.counted ? 'Counted' : 'Not counted'))].forEach((text, index) => peers.put(`${columnName(index)}4`, text, { ...HEADER, bold: false, align: index > 1 ? 'right' : undefined }));
  const c = Object.fromEntries(companies.map((company) => [company.symbol, {}]));
  line = 5;
  const peerLine = (key, label, what, format, work, bold = false) => {
    peers.put(`A${line}`, label, { bold });
    kind(peers, line, what);
    for (const company of companies) {
      const ref = `${letterOf(company)}${line}`, got = work(company, c[company.symbol], letterOf(company));
      const style = { format, bold, ...(company.counted || company === own ? {} : { fill: PALE }) };
      if (!got) peers.put(ref, MISSING, { ...style, ...LOOK.Missing });
      else if (got.literal !== undefined) peers.put(ref, got.literal, { ...style, align: 'right' });
      else peers.calc(ref, got.formula, got.sum ? words(got.sum) : got.value, { ...style, ...(got.link ? LOOK.Link : {}), ...(got.sum?.value === null ? LOOK.Missing : {}) });
      c[company.symbol][key] = { value: got ? (got.sum ? got.sum.value : got.value ?? null) : null, why: got?.sum?.why, cell: ref };
    }
    line++;
  };
  const link = (found) => found && { value: found.value, formula: found.formula ?? found.ref, link: true };
  peerLine('to', 'Twelve months to', 'Fact', DAY, (company) => ({ literal: serial(company.latest) }));
  peerLine('price', 'Price of a share, US$', 'Fact', SHARE, (company) => link(price[company.symbol]));
  peerLine('shares', 'Diluted shares, millions', 'Fact', MONEY, (company) => link(quarter(company, DILUTED, company.latest) ?? year(company, DILUTED, company.latest)));
  peerLine('market', 'All the shares at that price', 'Calculated', MONEY, (company, has) => ({ sum: sums.marketValue(has.price.value, has.shares.value), formula: `${has.price.cell}*${has.shares.cell}` }));
  peerLine('debt', 'Debt', 'Fact', MONEY, (company) => link(together(company.debt.map((tag) => held(company, tag)))));
  peerLine('minorities', 'Minority owners’ share', 'Fact', MONEY, (company) => link(held(company, company.minorities)));
  peerLine('cash', 'Cash and what it can sell', 'Fact', MONEY, (company) => link(together(company.cash.map((tag) => held(company, tag)))));
  peerLine('leases', 'Finance leases, not counted', 'Fact', MONEY, (company) => link(newest(company, 'FinanceLeaseLiability')));
  peerLine('whole', 'The whole company', 'Calculated', MONEY, (company, has) => {
    const owed = sums.netDebt({ debt: has.debt.value, leases: 0, preferred: 0, minorities: has.minorities.value ?? 0, cash: has.cash.value });
    const sum = sums.andThen(owed, (value) => sums.enterpriseValue(has.market.value, value));
    return { sum, formula: `IF(ISNUMBER(${has.debt.cell}),SUM(${has.market.cell}:${has.minorities.cell})-${has.cash.cell},"Missing: debt")` };
  }, true);
  line++;
  peerLine('sales', 'Sales', 'Fact', MONEY, (company) => link(months(company, company.sales)));
  peerLine('growth', 'Growth on the twelve months before', 'Calculated', PERCENT, (company, has) => {
    const before = months(company, company.sales, 1);
    return before && { sum: sums.change(before.value, has.sales.value), formula: `${has.sales.cell}/(${before.formula})-1` };
  });
  peerLine('profit', 'Operating profit', 'Fact', MONEY, (company) => link(company.operatingProfit ? months(company, company.operatingProfit) : together([months(company, company.beforeTax), months(company, company.interest)])));
  peerLine('margin', 'Kept from each $1 of sales', 'Calculated', PERCENT, (company, has) => ({ sum: sums.partOf(has.profit.value, has.sales.value), formula: `${has.profit.cell}/${has.sales.cell}` }));
  peerLine('depreciation', 'Depreciation and amortisation', 'Fact', MONEY, (company) => link(together(company.depreciation.map((tag) => months(company, tag)))));
  peerLine('ebitda', 'EBITDA', 'Calculated', MONEY, (company, has) => ({ sum: sums.ebitda(has.profit.value, has.depreciation.value), formula: `${has.profit.cell}+${has.depreciation.cell}` }), true);
  peerLine('netProfit', 'Net profit', 'Fact', MONEY, (company) => link(months(company, company.netProfit)));
  peerLine('each', 'Net profit for each share, US$', 'Calculated', SHARE, (company, has) => ({ sum: sums.profitAShare(has.netProfit.value, has.shares.value), formula: `${has.netProfit.cell}/${has.shares.cell}` }));
  line++;
  const guarded = (top, under) => `IF(${under}<=0,"${WORDS.not_positive}",IF(${top}/${under}>${sums.HIGHEST_MULTIPLE},"${WORDS.near_zero}",${top}/${under}))`;
  const PARTED = 'Left out: before and after a split-off';
  peerLine('toEbitda', 'Whole company to EBITDA', 'Calculated', TIMES, (company, has) => (company.priceDoesNotMatch ? { literal: PARTED } : { sum: sums.andThen({ value: has.whole.value, why: 'missing', missing: ['debt'] }, (value) => sums.multiple(value, has.ebitda.value)), formula: `IF(ISNUMBER(${has.whole.cell}),${guarded(has.whole.cell, has.ebitda.cell)},"Missing: debt")` }), true);
  peerLine('toProfit', 'Price to net profit', 'Calculated', TIMES, (company, has) => (company.priceDoesNotMatch ? { literal: PARTED } : { sum: sums.multiple(has.price.value, has.each.value), formula: guarded(has.price.cell, has.each.cell) }), true);
  for (const company of companies) {
    for (const key of ['toEbitda', 'toProfit']) {
      const { style, value } = peers.cells.get(c[company.symbol][key].cell);
      Object.assign(style, typeof value === 'string' ? { ...LOOK.Missing, bold: false, wrap: true, top: true } : { top: true });
      const row = Number(c[company.symbol][key].cell.replace(/\D/g, ''));
      peers.heights.set(row, 41);
      for (const column of ['A', 'B']) peers.cells.get(`${column}${row}`).style.top = true;
    }
  }
  line++;
  const range = (key) => `${c[counted[0].symbol][key].cell}:${c[counted.at(-1).symbol][key].cell}`;
  const values = (key) => counted.flatMap((company) => c[company.symbol][key].value ?? []);
  const me = c[subject];
  for (const [index, text] of ['Vertiv at what the market pays for them', 'Kind', 'Quarter of the way up', 'Middle', 'Three quarters up', 'Vertiv now', 'Companies used'].entries()) peers.put(`${columnName(index)}${line}`, text, { ...HEADER, wrap: true, align: index > 1 ? 'right' : undefined });
  peers.heights.set(line, 30);
  line++;
  const ways = [
    { key: 'toEbitda', label: 'Whole company to EBITDA', of: me.ebitda, net: { value: now.netDebt.value, ref: now.netDebt.ref } },
    { key: 'toProfit', label: 'Price to net profit', of: me.netProfit, net: null },
  ].map((way) => {
    peers.put(`A${line}`, way.label);
    kind(peers, line, 'Calculated');
    const found = [1, 2, 3].map((quarterUp, index) => {
      const sum = sums.partWay(values(way.key), quarterUp / 4), ref = `${columnName(index + 2)}${line}`;
      peers.calc(ref, quarterUp === 2 ? `MEDIAN(${range(way.key)})` : `QUARTILE(${range(way.key)},${quarterUp})`, sum.value, { format: TIMES });
      return { value: sum.value, cell: ref };
    });
    peers.calc(`F${line}`, me[way.key].cell, me[way.key].value, { format: TIMES });
    peers.calc(`G${line}`, `COUNT(${range(way.key)})`, values(way.key).length, { format: '0' });
    line++;
    peers.put(`A${line}`, 'Value of a Vertiv share, US$', { bold: true });
    kind(peers, line, 'Calculated');
    const each = found.map((times, index) => {
      const sum = sums.valueAtMultiple({ multiple: times.value, of: way.of.value, netDebt: way.net ? way.net.value : 0, dilutedShares: me.shares.value }).eachShare, ref = `${columnName(index + 2)}${line}`;
      peers.calc(ref, way.net ? `(${times.cell}*${way.of.cell}-${way.net.ref})/${me.shares.cell}` : `${times.cell}*${way.of.cell}/${me.shares.cell}`, words(sum), { format: SHARE, bold: true });
      return { value: sum.value, ref: peers.at(ref) };
    });
    peers.calc(`F${line}`, me.price.cell, me.price.value, { format: SHARE, bold: true });
    line++;
    return { ...way, found, each };
  });
  line++;
  ['Company', '', 'Why it is counted, or not'].forEach((text, index) => peers.put(`${columnName(index)}${line}`, text, HEADER));
  for (let index = 3; index < companies.length + 2; index++) peers.put(`${columnName(index)}${line}`, index === companies.length + 1 ? 'Source' : '', HEADER);
  line++;
  for (const company of companies.filter((one) => one !== own)) {
    peers.put(`A${line}`, company.name, { bold: true, top: true });
    peers.put(`B${line}`, company.counted ? 'Counted' : 'Not counted', { color: GREY, top: true });
    peers.words(line, 'C', columnName(companies.length), [company.why, company.care].filter(Boolean).join(' '));
    peers.put(`${columnName(companies.length + 1)}${line}`, 'Source', { color: BLUE, underline: true, top: true });
    peers.link(`${columnName(companies.length + 1)}${line}`, company.source);
    line++;
  }

  // --- Missing -------------------------------------------------------------------------------------
  gaps.put('A1', ...Object.values(title('What is missing, and what was left out')));
  gaps.put('A2', 'Nothing here was taken for zero without saying so. Where a figure exists, the third column says what counting it as owed would take from each share.', { color: GREY });
  ['', 'US$ millions', 'US$ a share', 'Why, and what it could change'].forEach((text, index) => gaps.put(`${columnName(index)}4`, text, { ...HEADER, align: index === 1 || index === 2 ? 'right' : undefined, indent: index === 3 ? 1 : undefined }));
  line = 5;
  const gap = (label, found, text, word = MISSING) => {
    gaps.put(`A${line}`, label, { bold: true, top: true, wrap: true });
    if (found) {
      gaps.calc(`B${line}`, found.ref, found.value, { ...LOOK.Link, format: MONEY, top: true });
      gaps.calc(`C${line}`, `B${line}/${now.shares.ref}`, sums.perShare(found.value, now.shares.value).value, { format: SHARE, top: true });
    } else {
      gaps.put(`B${line}`, word, { ...LOOK.Missing, top: true });
      gaps.put(`C${line}`, '', {});
    }
    gaps.words(line, 'D', 'D', text, { indent: 1 });
    line++;
  };
  gap('Finance leases', null, 'Vertiv files no figure for these, so none is counted as owed. The peers that do file one show small amounts. None is counted for any company, so all are treated alike.');
  gap('Minority owners’ share', null, 'Vertiv, nVent, Powell and Arista file no line for this. It is left out for them and counted for the others.');
  gap('Operating leases', newest(own, SUBJECT_BALANCES.operatingLeases), 'At 31 December 2025. Not counted as owed, because the rent is already taken from operating profit. Counting both would take it twice.');
  gap('Pensions owed', newest(own, SUBJECT_BALANCES.pensions), 'At 31 December 2025. Some people count this as debt. It is left out here.');
  gap('Still owed for companies bought', held(own, SUBJECT_BALANCES.owedForPurchases), 'At 30 September 2026. It depends on how those companies do. Left out.');
  gap('Paid ahead by customers', held(own, SUBJECT_BALANCES.paidAhead), 'At 30 September 2026. Counted in working capital, not as debt. This money has to be earned by delivering, and the cash it brought in is part of the cash in net debt. The largest item on this page.');
  gap('Cash it cannot use freely', held(own, SUBJECT_BALANCES.restricted), 'At 30 September 2026. Left out of cash. Counting it would add this much to a share, not take it.');
  gap('What shares pay above the safe rate', null, 'No source in Lyra. 4.5% is a round figure. One point more or less moves the discount rate by about 1.7 points. A published source would need its terms read, and the founder’s yes, first.');
  gap('Orders and backlog', null, 'Vertiv reports these, but not in the data the SEC gives out as figures. They would be the best check on the first two forecast years.');
  gap('Other people’s forecasts', null, 'None is used. Lyra has no licensed source, so the forecasts are Lyra’s own and nobody has checked them against the market’s.', 'Not used');
  gap('Sales by region and by kind of customer', null, 'Not in this data as figures. How much depends on a few very large customers cannot be seen here, and it matters.');
  gap('Buying companies, and buying back shares', null, 'The forecast has neither. Vertiv has done both, so its share count and its cash will not follow this path exactly.', 'Not forecast');
  gap('Growth beside the multiples', null, 'A multiple of last year’s profit takes no account of how fast profit is growing. Vertiv is growing faster than most of the companies counted, which is one reason its own multiple is higher.', 'Not counted');

  // --- Read first ----------------------------------------------------------------------------------
  front.put('A1', ...Object.values(title('Vertiv (VRT): what might a share be worth?')));
  front.words(2, 'A', 'F', 'Two ways of working it out, from public accounts, as of 24 December 2026. A study of method. It is not advice, and a range here is not a reason to buy or to sell.', { color: GREY });
  ['US$ a share', 'Low', 'Middle', 'High', '', 'How it was reached'].forEach((text, index) => front.put(`${columnName(index)}4`, text, { ...HEADER, align: index > 0 && index < 4 ? 'right' : undefined }));
  const answers = [
    { label: 'Its own future cash (DCF)', cells: cases.map(({ end }) => ({ ref: end.share.ref, value: end.share.shown })), note: 'Three forecasts at one discount rate. See Forecast.' },
    { label: 'Companies like it, by EBITDA', cells: ways[0].each, note: 'A quarter up, the middle and three quarters up. See Comparables.' },
    { label: 'Companies like it, by net profit', cells: ways[1].each, note: 'The same, on what is left after interest and tax.' },
  ];
  answers.forEach(({ label, cells, note }, index) => {
    front.put(`A${index + 5}`, label, { bold: true });
    cells.forEach((cell, column) => front.calc(`${columnName(column + 1)}${index + 5}`, cell.ref, cell.value, { ...LOOK.Link, format: SHARE }));
    front.put(`F${index + 5}`, note, { color: GREY });
  });
  front.put('A8', 'Price at the close, 24 December 2026', { bold: true, line: 'top' });
  front.put('B8', '', { line: 'top' });
  front.calc('C8', price[subject].ref, price[subject].value, { ...LOOK.Link, format: SHARE, bold: true, line: 'top' });
  front.put('D8', '', { line: 'top' });
  front.put('F8', 'Yahoo Finance.', { color: GREY });
  front.put('A10', 'What the cash answer leans on', PART);
  front.put('A11', 'Discount rate used');
  front.calc('C11', r.wacc.ref, r.wacc.value, { ...LOOK.Link, format: PERCENT });
  front.put('F11', 'High, because the share has moved about twice as much as the market. See Rate.', { color: GREY });
  front.put('A12', 'Part from years nobody forecast');
  cases.forEach(({ end }, index) => front.calc(`${columnName(index + 1)}12`, end.terminalShare.ref, end.terminalShare.shown, { ...LOOK.Link, format: PERCENT }));
  front.put('F12', 'The terminal value’s share of the whole company.', { color: GREY });
  const lower = method.gridRates.indexOf(-0.02) + 6, higher = method.gridRates.indexOf(0.02) + 6, central = columnName(method.gridGrowth.indexOf(method.growthForEver) + 1);
  front.put('A13', 'Middle case, rate 2 points higher or lower');
  front.calc('B13', grid.at(`${central}${higher}`), gridValues[higher - 6][method.gridGrowth.indexOf(method.growthForEver)], { ...LOOK.Link, format: SHARE });
  front.calc('D13', grid.at(`${central}${lower}`), gridValues[lower - 6][method.gridGrowth.indexOf(method.growthForEver)], { ...LOOK.Link, format: SHARE });
  front.put('F13', 'Two points higher on the left, two lower on the right. See Grid.', { color: GREY });
  front.put('A14', 'At the rate of companies like it');
  likeThem.forEach((cell, index) => front.calc(`${columnName(index + 1)}14`, cell.ref, cell.value, { ...LOOK.Link, format: SHARE }));
  front.put('F14', 'The same three forecasts, at the rate its peers’ calmer shares would give. See Rate and Grid.', { color: GREY });
  front.put('A16', 'How to read the figures', PART);
  [
    ['Fact', 'From a filing, a price or a published rate. Blue where it is first written, green where another sheet uses it.', LOOK.Fact],
    ['Forecast', 'Lyra’s own guess at a coming year. Yellow. Change it and everything follows.', LOOK.Forecast],
    ['Assumption', 'A choice about method. Yellow, with its reason beside it.', LOOK.Assumption],
    ['Calculated', 'Worked out from the others. Black.', LOOK.Calculated],
    [MISSING, 'Not filed, or not in the data the SEC gives out as figures. Never taken for zero without saying so. See Missing.', { ...LOOK.Missing, align: undefined }],
  ].forEach(([name, text, style], index) => {
    front.put(`A${index + 17}`, name, style);
    front.put(`B${index + 17}`, text);
  });
  front.put('A23', 'The rules it keeps', PART);
  [
    'Nothing filed after 24 December 2026 is used. Accounts run to 30 September 2026, filed 28 October 2026.',
    'Prices are adjusted for splits and carry their day. Share counts carry theirs.',
    'A multiple of a loss, or of a profit close to nothing, is left out and says so.',
    'Growth for ever must stay below the discount rate. If it does not, the sum refuses.',
    'Built by a script from three files, so anyone can build it again and get the same numbers: node scripts/valuation/build.mjs',
  ].forEach((text, index) => front.words(index + 24, 'A', 'F', text));

  const { count, wrong } = checkFormulas(sheets);
  if (wrong.length) throw new Error(`${wrong.length} of ${count} formulas do not come to what the sums say:\n  ${wrong.slice(0, 20).join('\n  ')}`);
  return { bytes: workbookFile(sheets, 'Vertiv: what might a share be worth?'), sheets, formulas: count, answers: { cases, ways, rate: r, now, grid: gridValues, likeThem, companies: c, price: price[subject].value } };
}

export const FILE = `${FOLDER}vertiv-2026-12-24.xlsx`;
export const readFiles = () => ['vertiv.facts.json', 'vertiv.inputs.json'].map((name) => JSON.parse(readFileSync(`${FOLDER}${name}`, 'utf8')));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { bytes, formulas, answers } = buildWorkbook(...readFiles());
  if (process.argv.includes('--check')) {
    if (!readFileSync(FILE).equals(bytes)) {
      console.error('The saved workbook is not what its files build. Run: node scripts/valuation/build.mjs');
      process.exit(1);
    }
  } else writeFileSync(FILE, bytes);
  const money = (value) => (typeof value === 'number' ? `$${value.toFixed(2)}` : value ?? 'no answer');
  console.log(`${formulas} formulas, each checked against the sums. ${(bytes.length / 1024).toFixed(0)} KB.`);
  console.log(`Rate ${(answers.rate.wacc.value * 100).toFixed(1)}%. Price ${money(answers.price)}.`);
  for (const { plan, answer } of answers.cases) console.log(`${plan.name}: ${money(answer.eachShare.value)} a share, ${(answer.terminalShare.value * 100).toFixed(0)}% from the terminal value`);
  console.log(`At its peers’ rate of ${(answers.rate.peerWacc.value * 100).toFixed(1)}%: ${answers.likeThem.map((one) => money(one.value)).join(' / ')}`);
  for (const { label, found, each } of answers.ways) console.log(`${label}: ${found.map((one) => `${one.value.toFixed(1)}x`).join(' / ')} is ${each.map((one) => money(one.value)).join(' / ')}`);
}
