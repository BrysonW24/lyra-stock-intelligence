/**
 * The one set of valuation sums, against the six lessons' worked examples and against figures worked by hand. The answers
 * are written out here as numbers and never worked out by the code under test. Pins too that a missing input is never a
 * zero, that growth at or above the rate is refused, and that a multiple of a loss is left out with its reason.
 */
import { describe, expect, it } from 'vitest';
import { BUYOUT, COMPARABLES, DEAL_GAIN, DEAL_PROFIT, EQUITY_BRIDGE, FIRST_DAY, TERMINAL, WINNERS_CURSE } from '../examples';
import {
  allToday,
  andThen,
  buyout,
  cashFlowValue,
  costOfEquity,
  dealGain,
  enterpriseValue,
  equityValue,
  firstDayMove,
  freeCashFlow,
  leftBehind,
  moneyMultiple,
  multiple,
  netDebt,
  partWay,
  perShare,
  profitAShareAfter,
  returnAYear,
  terminalValue,
  today,
  valueAtMultiple,
  wacc,
  winnersCurse,
  type Sum,
} from '../sums';

/** The number, or a failure that says why there is none. */
function value(sum: Sum): number {
  if (sum.value === null) throw new Error(`no answer: ${sum.why} ${sum.missing?.join(', ') ?? ''}`);
  return sum.value;
}

describe('the six examples', () => {
  it('EV to equity: 350 of forecast years and 1,325 of later ones, less 480 owed, is 1,195', () => {
    const { yearsToday, terminalToday, netDebt: owed } = EQUITY_BRIDGE.inputs;
    expect(value(equityValue(yearsToday + terminalToday, owed))).toBe(1_195);
  });

  it('DCF: 104.5 growing 2.5% at an 8% rate is 1,947.5 in year five, 1,325.4 today, 79.1% of the whole', () => {
    const { lastCashFlow, rate, growth, years, yearsToday } = TERMINAL.inputs;
    const terminal = terminalValue(lastCashFlow, rate, growth);
    expect(value(terminal)).toBeCloseTo(1_947.5, 6);
    const now = value(andThen(terminal, (amount) => today(amount, rate, years)));
    expect(now).toBeCloseTo(1_325.4, 1);
    expect(now / (now + yearsToday)).toBeCloseTo(0.791, 3);
  });

  it('LBO: 320 of their own becomes 716 in five years: 2.24 times, 17.5% a year, and the company is sold for 1,021', () => {
    const deal = buyout(BUYOUT.inputs);
    expect(value(deal.ownMoney)).toBe(320);
    expect(value(deal.moneyMultiple)).toBeCloseTo(2.24, 2);
    expect(value(deal.returnAYear)).toBeCloseTo(0.175, 3);
    expect(value(deal.exitValue)).toBe(1_021);
  });

  it('M&A: savings worth 500 bought with a premium of 450 leave 50 before costs, and a cost takes from it', () => {
    const { savings, premium } = DEAL_GAIN.inputs;
    expect(value(dealGain(savings, premium, 0))).toBe(50);
    expect(value(dealGain(savings, premium, 65))).toBe(-15);
  });

  it("M&A: Lyra's inputs reach the post's profit a share: 3.00 before, 2.88 paid in shares, 3.12 with a loan", () => {
    const { inputs, from } = DEAL_PROFIT;
    expect(inputs.targetMarketValue + inputs.premium).toBe(inputs.price);
    const after = profitAShareAfter(inputs);
    expect(value(after.before)).toBeCloseTo(3, 10);
    expect(value(after.newShares)).toBe(50);
    expect(value(after.withShares)).toBeCloseTo(2.88, 10);
    expect(value(after.withLoan)).toBeCloseTo(3.12, 10);
    // The premium is the post's. Every other input is ours, and is labelled so.
    expect(Object.entries(from).filter(([, origin]) => origin === 'post').map(([name]) => name)).toEqual(['premium']);
  });

  it('Comparables: the middle of four multiples is 11, the loss is left out, and a share comes to 9.60, 11.40 and 13.20', () => {
    const { companies, ebitda, netDebt: owed, dilutedShares } = COMPARABLES.inputs;
    const multiples = companies.map((company) => multiple(company.enterpriseValue, company.ebitda));
    expect(multiples.map((sum) => sum.value)).toEqual([8, 10, 12, 14, null]);
    expect(multiples.at(-1)).toEqual({ value: null, why: 'not_positive' });
    const usable = multiples.flatMap((sum) => (sum.value === null ? [] : [sum.value]));
    const shareAt = (part: number) => value(valueAtMultiple({ multiple: partWay(usable, part).value, of: ebitda, netDebt: owed, dilutedShares }).eachShare);
    expect(value(partWay(usable, 0.5))).toBe(11);
    expect([0.25, 0.5, 0.75].map((part) => shareAt(part).toFixed(2))).toEqual(['9.60', '11.40', '13.20']);
  });

  it('IPO: sold at 20 and closing at 24 is a 20% rise and 40m left behind on 10m shares', () => {
    const { offer, close, shares } = FIRST_DAY.inputs;
    expect(value(firstDayMove(offer, close))).toBeCloseTo(0.2, 10);
    expect(value(leftBehind(offer, close, shares))).toBe(40);
  });

  it("IPO: Lyra's inputs reach the post's winner's curse: 7.5% on average, and 3% lost on the shares received", () => {
    const curse = winnersCurse(WINNERS_CURSE.inputs.kinds);
    expect(value(curse.average)).toBeCloseTo(0.075, 10);
    expect(value(curse.received)).toBeCloseTo(-0.03, 10);
    expect(WINNERS_CURSE.from).toEqual({ kinds: 'lyra' });
    // Filled alike, everyone makes the average.
    const alike = winnersCurse(WINNERS_CURSE.inputs.kinds.map((kind) => ({ ...kind, filled: 1 })));
    expect(value(alike.received)).toBeCloseTo(0.075, 10);
  });
});

describe('the parts of a discounted cash flow, worked by hand', () => {
  it('free cash flow: 200 less a quarter in tax, plus 40, less 60 spent and 10 tied up, is 120', () => {
    expect(value(freeCashFlow({ operatingProfit: 200, taxRate: 0.25, depreciation: 40, capitalSpending: 60, workingCapitalIncrease: 10 }))).toBe(120);
  });

  it('WACC: 80% shares at 10% and 20% debt at 6% before a quarter in tax is 8.9%', () => {
    expect(value(costOfEquity({ safeRate: 0.04, beta: 1.2, marketExtra: 0.05 }))).toBeCloseTo(0.1, 12);
    expect(value(wacc({ equity: 800, debt: 200, costOfEquity: 0.1, costOfDebt: 0.06, taxRate: 0.25 }))).toBeCloseTo(0.089, 12);
    expect(value(wacc({ equity: 800, debt: 0, costOfEquity: 0.1, costOfDebt: 0.06, taxRate: 0.25 }))).toBeCloseTo(0.1, 12);
  });

  it('net debt counts leases, preferred shares and minorities as owed, and cash against it', () => {
    expect(value(netDebt({ debt: 300, leases: 40, preferred: 20, minorities: 10, cash: 150 }))).toBe(220);
    expect(value(netDebt({ debt: 0, leases: 0, preferred: 0, minorities: 0, cash: 150 }))).toBe(-150);
  });

  it('the whole sum: 110 and 121 at 10% are 100 each today, then 5% growth for ever', () => {
    const sum = cashFlowValue({ cashFlows: [110, 121], rate: 0.1, growth: 0.05, netDebt: 300, dilutedShares: 100 });
    // 121 x 1.05 / 0.05 = 2,541 at the end of year two, 2,100 today.
    expect(value(sum.years)).toBeCloseTo(200, 9);
    expect(value(sum.terminal)).toBeCloseTo(2_541, 9);
    expect(value(sum.terminalToday)).toBeCloseTo(2_100, 9);
    expect(value(sum.enterpriseValue)).toBeCloseTo(2_300, 9);
    expect(value(sum.terminalShare)).toBeCloseTo(2_100 / 2_300, 9);
    expect(value(sum.equity)).toBeCloseTo(2_000, 9);
    expect(value(sum.eachShare)).toBeCloseTo(20, 9);
  });

  it('a first year half a year away is worth more, and the terminal value moves with it', () => {
    const sum = cashFlowValue({ cashFlows: [110, 121], rate: 0.1, growth: 0.05, netDebt: 0, dilutedShares: 100, first: 0.5 });
    expect(value(sum.enterpriseValue)).toBeCloseTo(2_300 * 1.1 ** 0.5, 9);
    expect(value(allToday([110, 121], 0.1, 0))).toBeCloseTo(220, 9);
  });

  it('enterprise value and equity value are each other backwards', () => {
    expect(value(enterpriseValue(value(equityValue(1_675, 480)), 480))).toBe(1_675);
  });
});

describe('what has no answer', () => {
  it.each([0.08, 0.09])('refuses growth of %d for ever at an 8% rate, all the way to the share', (growth) => {
    expect(terminalValue(104.5, 0.08, growth)).toEqual({ value: null, why: 'growth_not_below_rate' });
    const sum = cashFlowValue({ cashFlows: [100, 104.5], rate: 0.08, growth, netDebt: 0, dilutedShares: 10 });
    expect(value(sum.years)).toBeGreaterThan(0);
    for (const step of [sum.terminal, sum.terminalToday, sum.enterpriseValue, sum.terminalShare, sum.equity, sum.eachShare]) expect(step).toEqual({ value: null, why: 'growth_not_below_rate' });
  });

  it('names what is missing and never takes it for zero', () => {
    expect(netDebt({ debt: 300, leases: null, preferred: 0, minorities: undefined, cash: 150 })).toEqual({ value: null, why: 'missing', missing: ['leases', 'minorities'] });
    expect(equityValue(1_675, null)).toEqual({ value: null, why: 'missing', missing: ['netDebt'] });
    expect(allToday([100, null, 120], 0.08)).toEqual({ value: null, why: 'missing', missing: ['year 2'] });
    const sum = cashFlowValue({ cashFlows: [110, 121], rate: 0.1, growth: 0.05, netDebt: null, dilutedShares: 100 });
    expect(value(sum.enterpriseValue)).toBeCloseTo(2_300, 9);
    expect(sum.eachShare).toEqual({ value: null, why: 'missing', missing: ['netDebt'] });
    expect(profitAShareAfter({ ...DEAL_PROFIT.inputs, loanRate: null }).withLoan).toEqual({ value: null, why: 'missing', missing: ['loanRate'] });
    expect(value(profitAShareAfter({ ...DEAL_PROFIT.inputs, loanRate: null }).withShares)).toBeCloseTo(2.88, 10);
  });

  it('leaves out a multiple of a loss, of nothing, and of a profit close to nothing', () => {
    expect(multiple(900, -20)).toEqual({ value: null, why: 'not_positive' });
    expect(multiple(900, 0)).toEqual({ value: null, why: 'not_positive' });
    expect(multiple(900, 8.9)).toEqual({ value: null, why: 'near_zero' });
    expect(value(multiple(900, 9))).toBe(100);
    expect(valueAtMultiple({ multiple: 11, of: -20, netDebt: 0, dilutedShares: 10 }).eachShare).toEqual({ value: null, why: 'not_positive' });
    expect(partWay([], 0.5)).toEqual({ value: null, why: 'missing', missing: ['companies'] });
  });

  it('gives no value for ever after to a year that made no cash, and none for a share when more is owed than there is', () => {
    expect(terminalValue(-5, 0.08, 0.02)).toEqual({ value: null, why: 'not_positive' });
    expect(perShare(value(equityValue(100, 480)), 50)).toEqual({ value: null, why: 'not_positive' });
  });

  it('refuses a buyout whose two sides differ', () => {
    const deal = buyout({ ...BUYOUT.inputs, ownMoney: 300 });
    expect(deal.ownMoney).toEqual({ value: null, why: 'does_not_balance' });
    expect(deal.returnAYear).toEqual({ value: null, why: 'does_not_balance' });
    expect(value(buyout({ ...BUYOUT.inputs, ownMoney: undefined }).ownMoney)).toBe(320);
  });

  it('refuses what is not a usable number', () => {
    expect(equityValue(Number.NaN, 1)).toEqual({ value: null, why: 'not_usable' });
    expect(perShare(100, 0)).toEqual({ value: null, why: 'not_usable' });
    expect(moneyMultiple(0, 10)).toEqual({ value: null, why: 'not_usable' });
    expect(returnAYear(100, 200, 0)).toEqual({ value: null, why: 'not_usable' });
    expect(today(100, -1, 1)).toEqual({ value: null, why: 'not_usable' });
    expect(wacc({ equity: 0, debt: 0, costOfEquity: 0.1, costOfDebt: 0.05, taxRate: 0.25 })).toEqual({ value: null, why: 'not_usable' });
    expect(winnersCurse([{ count: 1, move: 0.1, filled: 1.2 }]).received).toEqual({ value: null, why: 'not_usable' });
  });
});

it('the module can be loaded with import(): it exports nothing named then', async () => {
  expect(Object.keys(await import('../sums'))).not.toContain('then');
});
