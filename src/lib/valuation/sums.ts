/**
 * The valuation sums: one set, used by the lessons, the workbook (scripts/valuation) and the tests. Nothing else may
 * work one of these out for itself.
 *
 * Plain functions of numbers. No price, filing or page is read here, and nothing here says buy or sell.
 *
 * Every answer is a `Sum`: a number, or no number and why. A missing input gives no answer and is named; it is never
 * taken for zero (a company with no debt says 0). Nothing is rounded: whoever shows a figure rounds it once, there.
 *
 * Rates are fractions: 0.08 is 8%. Money is in one unit throughout a sum, and shares in that unit's count (millions of
 * dollars with millions of shares). No imports, so Node can read this file as it is.
 */

export type Why =
  /** An input is not known. `missing` names each one. */
  | 'missing'
  /** An input is not a usable number: not finite, or below zero where that means nothing. */
  | 'not_usable'
  /** Growth for ever at or above the discount rate: the sum has no answer. */
  | 'growth_not_below_rate'
  /** Dividing by a loss, or by nothing: the multiple would mean nothing. */
  | 'not_positive'
  /** The profit is so small beside the value that the multiple says more about the profit than the company. */
  | 'near_zero'
  /** What was paid and how it was paid for do not add up. */
  | 'does_not_balance';

export type Sum = { value: number; why?: undefined } | { value: null; why: Why; missing?: string[] };
export type Known = number | null | undefined;

const answer = (value: number): Sum => (Number.isFinite(value) ? { value } : { value: null, why: 'not_usable' });
const none = (why: Why): Sum => ({ value: null, why });

/** Works the sum out only when every input is known and finite. */
function from<K extends string>(inputs: Record<K, Known>, work: (known: Record<K, number>) => Sum): Sum {
  const names = Object.keys(inputs) as K[];
  const missing = names.filter((name) => inputs[name] === null || inputs[name] === undefined);
  if (missing.length) return { value: null, why: 'missing', missing };
  if (names.some((name) => !Number.isFinite(inputs[name]))) return none('not_usable');
  return work(inputs as Record<K, number>);
}

// --- from the accounts --------------------------------------------------------------------------

/** The last twelve months: the last whole year, plus this year so far, less the same part of the year before. */
export function lastTwelveMonths(year: Known, soFar: Known, sameLastYear: Known): Sum {
  return from({ year, soFar, sameLastYear }, (known) => answer(known.year + known.soFar - known.sameLastYear));
}

/** Operating profit before the wear on what the company owns: roughly the cash its trading brings in. */
export function ebitda(operatingProfit: Known, depreciation: Known): Sum {
  return from({ operatingProfit, depreciation }, (known) => answer(known.operatingProfit + known.depreciation));
}

/** How far a figure moved from the one before, as a fraction. A move from a loss, or from nothing, means nothing. */
export function change(before: Known, now: Known): Sum {
  return from({ before, now }, (known) => (known.before <= 0 ? none('not_positive') : answer(known.now / known.before - 1)));
}

/** One figure as a part of another, as a fraction: a margin, or spending beside sales. */
export function partOf(figure: Known, whole: Known): Sum {
  return from({ figure, whole }, (known) => (known.whole <= 0 ? none('not_positive') : answer(known.figure / known.whole)));
}

/** Cash from trading less what was spent on plant and software: what the accounts say was left over. */
export function cashAfterSpending(operatingCash: Known, plant: Known, software: Known): Sum {
  return from({ operatingCash, plant, software }, (known) => answer(known.operatingCash - known.plant - known.software));
}

/** Money tied up in trading: what customers owe and what is in stock, less what suppliers are owed and what customers paid ahead. */
export function workingCapital(held: { receivables: Known; stock: Known; owedToSuppliers: Known; paidAhead: Known }): Sum {
  return from(held, (known) => answer(known.receivables + known.stock - known.owedToSuppliers - known.paidAhead));
}

// --- from the whole company to one share ---------------------------------------------------------

/** What is owed ahead of the shareholders, less cash. Leases, preferred shares and minorities count as owed. */
export function netDebt(owed: { debt: Known; leases: Known; preferred: Known; minorities: Known; cash: Known }): Sum {
  return from(owed, ({ debt, leases, preferred, minorities, cash }) => answer(debt + leases + preferred + minorities - cash));
}

/** Enterprise value less net debt: what is left for the shareholders. */
export function equityValue(enterpriseValue: Known, netDebtOwed: Known): Sum {
  return from({ enterpriseValue, netDebt: netDebtOwed }, (known) => answer(known.enterpriseValue - known.netDebt));
}

/** What the market says all the shares are worth. */
export function marketValue(price: Known, dilutedShares: Known): Sum {
  return from({ price, dilutedShares }, (known) => (known.price < 0 || known.dilutedShares <= 0 ? none('not_usable') : answer(known.price * known.dilutedShares)));
}

/** The other way: what the market's value of the shares says the whole company is worth. */
export function enterpriseValue(equity: Known, netDebtOwed: Known): Sum {
  return from({ equity, netDebt: netDebtOwed }, (known) => answer(known.equity + known.netDebt));
}

/** For each diluted share. Nothing is left for a share when the company owes more than it is worth. */
export function perShare(equity: Known, dilutedShares: Known): Sum {
  return from({ equity, dilutedShares }, (known) => (known.dilutedShares <= 0 ? none('not_usable') : known.equity <= 0 ? none('not_positive') : answer(known.equity / known.dilutedShares)));
}

// --- discounted cash flow ------------------------------------------------------------------------

/** Cash the business makes for everyone who funds it, before interest. Working capital is the increase: money tied up. */
export function freeCashFlow(year: { operatingProfit: Known; taxRate: Known; depreciation: Known; capitalSpending: Known; workingCapitalIncrease: Known }): Sum {
  return from(year, (known) => answer(known.operatingProfit * (1 - known.taxRate) + known.depreciation - known.capitalSpending - known.workingCapitalIncrease));
}

export interface YearAhead {
  sales: Sum;
  operatingProfit: Sum;
  depreciation: Sum;
  capitalSpending: Sum;
  workingCapital: Sum;
  workingCapitalIncrease: Sum;
  freeCashFlow: Sum;
}

/** One forecast year from the year before it: every line is a part of that year's sales. */
export function yearAhead(before: { sales: Known; workingCapital: Known }, plan: { growth: Known; margin: Known; taxRate: Known; depreciation: Known; capitalSpending: Known; workingCapital: Known }): YearAhead {
  const sales = from({ sales: before.sales, growth: plan.growth }, (known) => answer(known.sales * (1 + known.growth)));
  const part = (share: Known, name: string) => andThen(sales, (value) => from({ [name]: share }, (known) => answer(value * known[name]!)));
  const operatingProfit = part(plan.margin, 'margin');
  const depreciation = part(plan.depreciation, 'depreciation');
  const capitalSpending = part(plan.capitalSpending, 'capitalSpending');
  const held = part(plan.workingCapital, 'workingCapital');
  const workingCapitalIncrease = andThen(held, (now) => from({ workingCapital: before.workingCapital }, (known) => answer(now - known.workingCapital)));
  return {
    sales,
    operatingProfit,
    depreciation,
    capitalSpending,
    workingCapital: held,
    workingCapitalIncrease,
    freeCashFlow: freeCashFlow({ operatingProfit: operatingProfit.value, taxRate: plan.taxRate, depreciation: depreciation.value, capitalSpending: capitalSpending.value, workingCapitalIncrease: workingCapitalIncrease.value }),
  };
}

/** A measured beta moved towards the market's own, which is 1: a short record overstates how unusual a share is. */
export function settledBeta(measured: Known, weight: Known): Sum {
  return from({ measured, weight }, (known) => (known.weight < 0 || known.weight > 1 ? none('not_usable') : answer(known.measured * known.weight + 1 - known.weight)));
}

/** What a shareholder asks for a year: the safe rate, plus the share's part of the market's extra. */
export function costOfEquity(inputs: { safeRate: Known; beta: Known; marketExtra: Known }): Sum {
  return from(inputs, ({ safeRate, beta, marketExtra }) => answer(safeRate + beta * marketExtra));
}

/** WACC: what the company's funding costs a year, by how much of it is shares and how much is debt. Interest saves tax. */
export function wacc(inputs: { equity: Known; debt: Known; costOfEquity: Known; costOfDebt: Known; taxRate: Known }): Sum {
  return from(inputs, (known) => {
    const all = known.equity + known.debt;
    if (known.equity < 0 || known.debt < 0 || all <= 0) return none('not_usable');
    return answer((known.equity / all) * known.costOfEquity + (known.debt / all) * known.costOfDebt * (1 - known.taxRate));
  });
}

/** An amount `years` from now, worth today. */
export function today(amount: Known, rate: Known, years: Known): Sum {
  return from({ amount, rate, years }, (known) => (known.rate <= -1 ? none('not_usable') : answer(known.amount / (1 + known.rate) ** known.years)));
}

/** A row of yearly amounts worth today. The first is `first` years away: 1 when each arrives at the year's end. */
export function allToday(amounts: Known[], rate: Known, first = 1): Sum {
  let total = 0;
  for (const [index, amount] of amounts.entries()) {
    const one = today(amount, rate, first + index);
    if (one.value === null) return one.missing?.includes('amount') ? { ...one, missing: [`year ${index + 1}`] } : one;
    total += one.value;
  }
  return answer(total);
}

/** Every year after the last one forecast, as one amount at the end of that year. Refused unless growth is below the rate. */
export function terminalValue(lastCashFlow: Known, rate: Known, growth: Known): Sum {
  return from({ lastCashFlow, rate, growth }, (known) => {
    if (known.growth >= known.rate) return none('growth_not_below_rate');
    if (known.lastCashFlow <= 0) return none('not_positive');
    return answer((known.lastCashFlow * (1 + known.growth)) / (known.rate - known.growth));
  });
}

export interface CashFlowValue {
  /** The forecast years, worth today. */
  years: Sum;
  /** All the years after them, as one amount at the end of the last one. */
  terminal: Sum;
  terminalToday: Sum;
  enterpriseValue: Sum;
  /** How much of the enterprise value is the years nobody has forecast, as a fraction. */
  terminalShare: Sum;
  equity: Sum;
  eachShare: Sum;
}

/** The whole sum, with every step kept so each can be shown. */
export function cashFlowValue(inputs: { cashFlows: Known[]; rate: Known; growth: Known; netDebt: Known; dilutedShares: Known; first?: number }): CashFlowValue {
  const { cashFlows, rate, growth, first = 1 } = inputs;
  const years = allToday(cashFlows, rate, first);
  const terminal = terminalValue(cashFlows.at(-1), rate, growth);
  const terminalToday = andThen(terminal, (value) => today(value, rate, first + cashFlows.length - 1));
  const whole = andThen(years, (now) => andThen(terminalToday, (later) => answer(now + later)));
  const terminalShare = andThen(whole, (value) => (value <= 0 ? none('not_positive') : andThen(terminalToday, (later) => answer(later / value))));
  const equity = andThen(whole, (value) => equityValue(value, inputs.netDebt));
  return { years, terminal, terminalToday, enterpriseValue: whole, terminalShare, equity, eachShare: andThen(equity, (value) => perShare(value, inputs.dilutedShares)) };
}

/** The next step of a sum, or the first reason there is none. Never named `then`: a module that exports one cannot be loaded with import(). */
export function andThen(sum: Sum, next: (value: number) => Sum): Sum {
  return sum.value === null ? sum : next(sum.value);
}

// --- companies like it ---------------------------------------------------------------------------

/** Above this many times, the profit is close to nothing and the multiple is left out. */
export const HIGHEST_MULTIPLE = 100;

/** Value for each $1 of sales, EBITDA or profit. Left out, with the reason, when that is a loss or close to nothing. */
export function multiple(value: Known, of: Known): Sum {
  return from({ value, of }, (known) => {
    if (known.of <= 0 || known.value <= 0) return none('not_positive');
    return known.value / known.of > HIGHEST_MULTIPLE ? none('near_zero') : answer(known.value / known.of);
  });
}

/** The value `part` of the way up a list, as a spreadsheet's QUARTILE and MEDIAN give it: 0.5 is the middle. */
export function partWay(values: number[], part: number): Sum {
  if (!values.length) return { value: null, why: 'missing', missing: ['companies'] };
  if (!values.every(Number.isFinite) || !(part >= 0 && part <= 1)) return none('not_usable');
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * part;
  const below = sorted[Math.floor(at)]!;
  return answer(below + (sorted[Math.ceil(at)]! - below) * (at - Math.floor(at)));
}

/** A company's value at what the market pays for companies like it: a multiple of its own figure, less its net debt, for each share. */
export function valueAtMultiple(inputs: { multiple: Known; of: Known; netDebt: Known; dilutedShares: Known }): { enterpriseValue: Sum; equity: Sum; eachShare: Sum } {
  const whole = from({ multiple: inputs.multiple, of: inputs.of }, (known) => (known.of <= 0 ? none('not_positive') : answer(known.multiple * known.of)));
  const equity = andThen(whole, (value) => equityValue(value, inputs.netDebt));
  return { enterpriseValue: whole, equity, eachShare: andThen(equity, (value) => perShare(value, inputs.dilutedShares)) };
}

// --- a buyout paid for with debt -----------------------------------------------------------------

/** What the buyers get back for each $1 they put in. */
export function moneyMultiple(putIn: Known, gotBack: Known): Sum {
  return from({ putIn, gotBack }, (known) => (known.putIn <= 0 || known.gotBack < 0 ? none('not_usable') : answer(known.gotBack / known.putIn)));
}

/** The same as a return a year, when money goes in once and comes back once. */
export function returnAYear(putIn: Known, gotBack: Known, years: Known): Sum {
  return from({ years }, (known) => (known.years <= 0 ? none('not_usable') : andThen(moneyMultiple(putIn, gotBack), (times) => answer(times ** (1 / known.years) - 1))));
}

export interface Buyout {
  /** The buyers' own money: what the price and fees come to, less the loan. */
  ownMoney: Sum;
  moneyMultiple: Sum;
  returnAYear: Sum;
  /** What the whole company is sold for: what the buyers get, and what is still owed. */
  exitValue: Sum;
}

/** `ownMoney` is checked against price + fees - debt when it is given: a deal whose two sides differ is refused. */
export function buyout(deal: { price: Known; fees: Known; debt: Known; ownMoney?: Known; exitEquity: Known; exitDebt: Known; years: Known }): Buyout {
  const { price, fees, debt, exitEquity, exitDebt, years } = deal;
  const ownMoney = from({ price, fees, debt }, (known) => {
    const needed = known.price + known.fees - known.debt;
    return typeof deal.ownMoney === 'number' && Math.abs(deal.ownMoney - needed) > 1e-6 * Math.max(1, needed) ? none('does_not_balance') : answer(needed);
  });
  return {
    ownMoney,
    moneyMultiple: andThen(ownMoney, (own) => moneyMultiple(own, exitEquity)),
    returnAYear: andThen(ownMoney, (own) => returnAYear(own, exitEquity, years)),
    exitValue: enterpriseValue(exitEquity, exitDebt),
  };
}

// --- one company buying another ------------------------------------------------------------------

/** What the buyer's shareholders keep: the savings, less what was paid above the market's price, less the cost of the deal. */
export function dealGain(savings: Known, premium: Known, costs: Known): Sum {
  return from({ savings, premium, costs }, (known) => answer(known.savings - known.premium - known.costs));
}

export function profitAShare(profit: Known, shares: Known): Sum {
  return from({ profit, shares }, (known) => (known.shares <= 0 ? none('not_usable') : answer(known.profit / known.shares)));
}

export interface Deal {
  buyerProfit: Known;
  buyerShares: Known;
  /** What one of the buyer's shares trades at: new shares are issued at it. */
  buyerSharePrice: Known;
  targetProfit: Known;
  /** The first year's savings, before tax. */
  firstYearSavings: Known;
  /** Paid for the target, premium included. */
  price: Known;
  loanRate: Known;
  taxRate: Known;
}

/** The buyer's profit a share before the deal, after it paid all in new shares, and after it paid all with a loan. */
export function profitAShareAfter(deal: Deal): { before: Sum; newShares: Sum; withShares: Sum; withLoan: Sum } {
  const joined = from({ buyerProfit: deal.buyerProfit, targetProfit: deal.targetProfit, firstYearSavings: deal.firstYearSavings, taxRate: deal.taxRate }, (known) =>
    answer(known.buyerProfit + known.targetProfit + known.firstYearSavings * (1 - known.taxRate)),
  );
  const newShares = from({ price: deal.price, buyerSharePrice: deal.buyerSharePrice }, (known) => (known.buyerSharePrice <= 0 ? none('not_usable') : answer(known.price / known.buyerSharePrice)));
  const interest = from({ price: deal.price, loanRate: deal.loanRate, taxRate: deal.taxRate }, (known) => answer(known.price * known.loanRate * (1 - known.taxRate)));
  return {
    before: profitAShare(deal.buyerProfit, deal.buyerShares),
    newShares,
    withShares: andThen(joined, (profit) => andThen(newShares, (extra) => from({ buyerShares: deal.buyerShares }, (known) => profitAShare(profit, known.buyerShares + extra)))),
    withLoan: andThen(joined, (profit) => andThen(interest, (cost) => profitAShare(profit - cost, deal.buyerShares))),
  };
}

// --- a company's first day on the market ---------------------------------------------------------

/** How far the first close is from the offer price, as a fraction. */
export function firstDayMove(offer: Known, close: Known): Sum {
  return from({ offer, close }, (known) => (known.offer <= 0 || known.close < 0 ? none('not_usable') : answer(known.close / known.offer - 1)));
}

/** What the company would have raised at the first close, less what it did raise. */
export function leftBehind(offer: Known, close: Known, shares: Known): Sum {
  return from({ offer, close, shares }, (known) => (known.offer <= 0 || known.shares < 0 ? none('not_usable') : answer((known.close - known.offer) * known.shares)));
}

/** One kind of offer: how many of them there are, how they move on the first day, and how much of an order is filled. */
export interface OfferKind {
  count: number;
  move: number;
  /** 1 is all of it. The offers everyone wants fill the least. */
  filled: number;
}

/** What the offers did on average, and what someone who asked for the same amount of each really made on the shares they were given. */
export function winnersCurse(kinds: OfferKind[]): { average: Sum; received: Sum } {
  const usable = kinds.every(({ count, move, filled }) => count >= 0 && Number.isFinite(count) && Number.isFinite(move) && filled >= 0 && filled <= 1);
  const weighted = (weight: (kind: OfferKind) => number): Sum => {
    const all = kinds.reduce((total, kind) => total + weight(kind), 0);
    return usable && all > 0 ? answer(kinds.reduce((total, kind) => total + weight(kind) * kind.move, 0) / all) : none('not_usable');
  };
  return { average: weighted((kind) => kind.count), received: weighted((kind) => kind.count * kind.filled) };
}
