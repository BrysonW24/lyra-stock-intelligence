/**
 * The six lessons' worked examples: invented companies, so the inputs can be round and the sums followed by hand.
 *
 * `from` says whose number each input is. 'post' is a figure given in the post the lessons come from (SOURCE), restated in
 * our words. 'lyra' is one of Lyra's own invented inputs: the post gives only the answer, or nothing at all. A lesson must
 * keep that difference where it shows one.
 */
import type { Deal, OfferKind } from './sums';

export const SOURCE = { name: 'Convexita', date: '2026-12-26', url: 'https://www.instagram.com/p/Dha1V_0l6p2/' } as const;

export type From = 'post' | 'lyra';
export interface Example<T> {
  inputs: T;
  from: Record<keyof T, From>;
}

/** Every input of one example has the same origin. */
const allFrom = <T extends object>(origin: From, inputs: T): Example<T> => ({ inputs, from: Object.fromEntries(Object.keys(inputs).map((key) => [key, origin])) as Record<keyof T, From> });

/** Millions of euros. The first five years' cash flows are given as one amount, already worth today. */
export const EQUITY_BRIDGE = allFrom('post', { yearsToday: 350, terminalToday: 1_325, netDebt: 480 });

/** Millions of euros. */
export const TERMINAL = allFrom('post', { rate: 0.08, growth: 0.025, lastCashFlow: 104.5, years: 5, yearsToday: 350 });

/** Millions. */
export const BUYOUT = allFrom('post', { price: 800, fees: 20, debt: 500, ownMoney: 320, exitEquity: 716, exitDebt: 305, years: 5 });

/** Millions. Before the costs of the deal, which the post does not give. */
export const DEAL_GAIN = allFrom('post', { savings: 500, premium: 450 });

/**
 * Millions, and one share's price. The post gives only the three answers: 3.00 before, 2.88 paid in shares, 3.12 paid with
 * a loan. These inputs reach them and keep its premium: 1,550 on the market, plus 450, is the 2,000 paid.
 */
export const DEAL_PROFIT: Example<Deal & { targetMarketValue: number; premium: number }> = {
  inputs: { buyerProfit: 675, buyerShares: 225, buyerSharePrice: 40, targetProfit: 102, firstYearSavings: 20, targetMarketValue: 1_550, premium: 450, price: 2_000, loanRate: 0.06, taxRate: 0.25 },
  from: { buyerProfit: 'lyra', buyerShares: 'lyra', buyerSharePrice: 'lyra', targetProfit: 'lyra', firstYearSavings: 'lyra', targetMarketValue: 'lyra', premium: 'post', price: 'lyra', loanRate: 'lyra', taxRate: 'lyra' },
};

/** Millions. The post gives no figures for this lesson, so all of it is Lyra's. One company makes a loss, to show it left out. */
export const COMPARABLES = allFrom('lyra', {
  companies: [
    { name: 'Company A', enterpriseValue: 640, ebitda: 80 },
    { name: 'Company B', enterpriseValue: 900, ebitda: 90 },
    { name: 'Company C', enterpriseValue: 1_200, ebitda: 100 },
    { name: 'Company D', enterpriseValue: 2_100, ebitda: 150 },
    { name: 'Company E', enterpriseValue: 300, ebitda: -20 },
  ],
  ebitda: 120,
  netDebt: 180,
  dilutedShares: 100,
});

/** One share's price, and millions of shares. */
export const FIRST_DAY = allFrom('post', { offer: 20, close: 24, shares: 10 });

/**
 * The post gives only the two answers: 7.5% on average, 3% lost by someone who takes what they are given. Half the offers
 * are wanted by everyone, rise 25% and fill a quarter of each order; half are not, fall 10% and fill all of it.
 */
export const WINNERS_CURSE: Example<{ kinds: OfferKind[] }> = allFrom('lyra', {
  kinds: [
    { count: 10, move: 0.25, filled: 0.25 },
    { count: 10, move: -0.1, filled: 1 },
  ],
});
