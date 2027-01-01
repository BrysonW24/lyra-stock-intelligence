import { lessonLink } from '@/lib/lessons';
import type { WayPicture } from '@/lib/ways-pictures';

/** One sentence, or one to a line. */
export type Words = string | string[];

/**
 * The ways to invest and borrow: one full guide each, opened from Explore under Learn and from Guides
 * (learn-ways-to-invest-v4.html). What it is, how it is done, what to look for, worked examples and what goes wrong.
 * Every price here is made up, and the page says so. The guides explain; they never say buy or sell.
 */
export interface WayExample {
  name: string;
  why: Words;
  /** What it came to. */
  result: string;
  good: boolean;
}

export interface Way {
  id: string;
  name: string;
  /** A few words under the name. */
  short: string;
  /** What you pay, the most you can gain and the most you can lose. */
  facts: [label: string, value: string][];
  what: Words;
  picture: WayPicture;
  how: [step: string, more: Words][];
  look: [name: string, why: string][];
  examples: WayExample[];
  wrong: Words;
  also?: { title: string; words: Words };
  /** The two-minute lesson on the same thing. */
  lesson: string;
}

export const WAYS: readonly Way[] = [
  {
    id: 'etfs',
    name: 'ETFs',
    short: 'A basket in one unit',
    facts: [['You pay', 'Price + yearly fee'], ['Most to gain', 'No set limit'], ['Most to lose', 'What you put in']],
    what: ['An exchange-traded fund owns many shares at once.', 'One unit gives you a slice of all of them, and it trades on the market like a share.'],
    picture: 'fee',
    how: [
      ['Choose what it follows', 'A country, an industry, dividend payers, or a manager who picks.'],
      ['Read the fund’s own page', 'It lists the holdings, the fee and the past returns.'],
      ['Place an order like any share', 'Same broker, same order types, same brokerage.'],
      ['Payouts arrive through the year', 'As cash, or as more units if you ask for that.'],
    ],
    look: [
      ['What is inside', 'Two funds can hold the same ten companies.'],
      ['The yearly fee', 'It comes out every year, good or bad.'],
      ['The worst fall', 'How far it has dropped from a high.'],
      ['Size and spread', 'A small fund can cost more to get in and out of.'],
      ['Currency', 'A US fund also moves with the Australian dollar.'],
    ],
    examples: [
      { name: 'One company halves', why: 'It is 1 of 50 equal holdings, so the basket loses 1%.', result: '-1%', good: false },
      { name: 'The whole market falls 20%', why: 'The basket holds the market, so it falls too.', result: '-20%', good: false },
    ],
    wrong: ['A narrow fund is not spread out.', 'ARKK fell 69% from its high in the five years to December 2026.'],
    lesson: lessonLink('what-you-can-own', 'etfs'),
  },
  {
    id: 'options',
    name: 'Options',
    short: 'A choice, with a deadline',
    facts: [['You pay', 'A premium'], ['Buyer can lose', 'The premium'], ['Seller can lose', 'Far more']],
    what: ['An option is the right to trade a share at a set price until a set day.', 'A call is the right to buy.', 'A put is the right to sell.', 'The buyer has the choice.', 'The seller has to go along with it.'],
    picture: 'four',
    how: [
      ['Ask the broker for options access', 'They check you know the risks first.'],
      ['Choose the share, strike and end date', 'The strike is the set price.'],
      ['Pay the premium', ['Priced per share.', 'One ASX or US contract is usually 100 shares.']],
      ['It ends one of three ways', ['Sold on, used, or left to run out.', 'Most are sold on.']],
    ],
    look: [
      ['Break-even', 'The strike plus the premium for a call, minus it for a put.'],
      ['Days left', 'An option loses value as the end date nears.'],
      ['Implied volatility', 'High means the premium is dear.'],
      ['Volume and spread', 'Few traders means a poor price on the way out.'],
    ],
    examples: [
      { name: 'Right on direction and time', why: 'The share moves past break-even before the end date.', result: 'Gain', good: true },
      { name: 'Right, but too late', why: ['The share moves a week after it ends.', 'The premium is gone.'], result: '-100%', good: false },
    ],
    wrong: 'Selling an option you have not covered can cost many times what you were paid.',
    lesson: lessonLink('orders-and-instruments', 'options-selling-a-call'),
  },
  {
    id: 'calls',
    name: 'Calls',
    short: 'The right to buy',
    facts: [['You pay', '$300'], ['Most to gain', 'No set limit'], ['Most to lose', '$300']],
    what: ['A call gains when the share rises past the strike by more than you paid.', 'Here the strike is $50, the premium is $3 and the contract covers 100 shares.'],
    picture: 'call',
    how: [
      ['Pick a strike', 'Nearer today’s price costs more and needs a smaller move.'],
      ['Pick an end date', 'More time costs more.'],
      ['Buy to open', '$3 a share for 100 shares is $300.'],
      ['Close it or use it', 'Using it means finding $5,000 for the shares.'],
    ],
    look: [
      ['Break-even: $53', 'Under that on the last day, it lost money.'],
      ['How big a move it needs', 'From $50 that is 6%.'],
      ['Results dates', 'Premiums often fall the day after.'],
    ],
    examples: [
      { name: 'Share ends at $60', why: ['Worth $1,000.', 'It cost $300.'], result: '+$700', good: true },
      { name: 'Share ends at $52', why: ['Worth $200.', 'It cost $300.'], result: '-$100', good: false },
      { name: 'Share ends at $48', why: 'Worth nothing.', result: '-$300', good: false },
    ],
    wrong: 'A share can rise and the call still lose, because the rise was too small or too slow.',
    lesson: lessonLink('orders-and-instruments', 'options-a-call'),
  },
  {
    id: 'puts',
    name: 'Puts',
    short: 'The right to sell',
    facts: [['You pay', '$300'], ['Most to gain', '$4,700'], ['Most to lose', '$300']],
    what: ['A put gains when the share falls.', 'People use one as insurance on shares they own, or to gain from a fall.', 'Here the strike is $50 and the premium is $3, for 100 shares.'],
    picture: 'put',
    how: [
      ['Decide what it is for', 'Cover for shares you hold, or a view on a fall.'],
      ['Pick a strike', 'Lower is cheaper, and covers less.'],
      ['Buy to open', '$3 a share for 100 shares is $300.'],
      ['Close it or use it', 'Using it sells your shares at $50.'],
    ],
    look: [
      ['Break-even: $47', 'Above that on the last day, it lost money.'],
      ['The cost of cover', '$300 on $5,000 of shares is 6%.'],
      ['When it ends', 'Cover stops that day.'],
    ],
    examples: [
      { name: 'As insurance: share ends at $35', why: ['Your shares lose $1,500.', 'The put makes $1,200.'], result: '-$300', good: false },
      { name: 'As insurance: share ends at $55', why: ['Your shares make $500.', 'The put cost $300.'], result: '+$200', good: true },
      { name: 'On its own: share ends at $50', why: 'Worth nothing.', result: '-$300', good: false },
    ],
    wrong: 'Cover bought after a fall is dear, because everyone wants it then.',
    lesson: lessonLink('orders-and-instruments', 'options-a-put'),
  },
  {
    id: 'shorts',
    name: 'Shorts',
    short: 'Gains when a price falls',
    facts: [['You pay', 'Borrow fee'], ['Most to gain', '$5,000'], ['Most to lose', 'No limit']],
    what: ['Borrowed shares are sold now, then bought back later and returned.', 'If the price fell, you keep the difference.', 'If it rose, you pay it.', 'Here it is 100 shares sold at $50.'],
    picture: 'short',
    how: [
      ['Open an account that allows it', 'Not every Australian broker does.'],
      ['The broker finds shares to borrow', 'If there are none, there is no trade.'],
      ['The shares are sold, and you leave a deposit', 'The broker holds it in case the price rises.'],
      ['Buy them back and return them', 'You choose when, unless the lender calls them in.'],
    ],
    look: [
      ['The borrow fee', 'It can jump when many people are short.'],
      ['How crowded it is', 'A squeeze is a rush to buy back at once.'],
      ['Dividend dates', 'You owe the lender any dividend paid.'],
      ['News due', 'One headline can gap the price past a stop.'],
    ],
    examples: [
      { name: 'Share falls to $35', why: 'Sold at $50, bought back at $35.', result: '+$1,500', good: true },
      { name: 'Share rises to $80', why: 'Bought back $30 higher.', result: '-$3,000', good: false },
      { name: 'A $1 dividend is paid', why: 'You owe it on 100 shares.', result: '-$100', good: false },
    ],
    wrong: ['A share can only fall to nought, but it can rise without end.', 'That is why the loss has no limit.'],
    lesson: lessonLink('orders-and-instruments', 'short-selling'),
  },
  {
    id: 'futures',
    name: 'Futures',
    short: 'A deal for a set day',
    facts: [['You put down', 'A deposit'], ['Most to gain', 'No set limit'], ['Most to lose', 'More than it']],
    what: ['A future is a promise to trade something at a set price on a set day.', 'Both sides are bound.', 'You leave a deposit and every day’s move is settled in cash.', 'Here it is one Micro E-mini S&P 500 contract, worth US$5 a point.'],
    picture: 'future',
    how: [
      ['Open a futures account', 'It is separate from a share account.'],
      ['Learn the contract', 'What one point is worth, and when it ends.'],
      ['Leave the deposit', ['Called margin.', 'The exchange and broker set it.']],
      ['Settle each day', ['Gains are paid in.', 'Losses are taken out.']],
      ['Close or roll it', 'Most people close before the last day.'],
    ],
    look: [
      ['Dollars per point', 'It turns a small move into real money.'],
      ['The full size', 'Not the deposit, the whole amount you control.'],
      ['Top-up rules', 'Money can be due the same day.'],
      ['Overnight hours', 'Prices move while you sleep.'],
    ],
    examples: [
      { name: 'Index rises 100 points', why: '100 x US$5.', result: '+US$500', good: true },
      { name: 'Index falls 600 points', why: '600 x US$5, more than the US$2,500 deposit.', result: '-US$3,000', good: false },
    ],
    wrong: ['The deposit is not the most you can lose.', 'You can owe more.'],
    lesson: lessonLink('orders-and-instruments', 'futures'),
  },
  {
    id: 'margin-loans',
    name: 'Margin loans',
    short: 'Borrow to buy more',
    facts: [['You pay', 'Interest'], ['Gains', 'Doubled here'], ['Losses', 'Doubled here']],
    what: ['You borrow to buy more shares, and the shares are the lender’s security.', 'Here $10,000 of your own sits beside $10,000 borrowed.'],
    picture: 'margin',
    how: [
      ['Apply to a lender', 'They check your income and debts.'],
      ['See what they lend on', 'Each share has its own limit.'],
      ['Buy with both', 'Your money and theirs.'],
      ['Keep the loan under the limit', 'If shares fall, you add money or sell.'],
    ],
    look: [
      ['The loan limit', 'Here 70% of what the shares are worth.'],
      ['How far to a margin call', 'Here a fall of 29%.'],
      ['The interest rate', 'At 9%, $10,000 costs $900 a year.'],
      ['How fast you must pay', 'Often about a day.'],
    ],
    examples: [
      { name: 'Shares rise 20%', why: ['$20,000 becomes $24,000.', 'Before interest.'], result: '+40%', good: true },
      { name: 'Shares fall 30%', why: '$14,000 is left, and $10,000 is owed.', result: '-60%', good: false },
    ],
    wrong: 'A margin call often comes at the low, so shares are sold at the worst time.',
    lesson: lessonLink('orders-and-instruments', 'margin-loans'),
  },
  {
    id: 'borrow-on-shares',
    name: 'Borrow on shares',
    short: 'Cash without selling',
    facts: [['You pay', 'Interest'], ['You keep', 'Your shares'], ['The risk', 'A forced sale']],
    what: ['You offer shares you own as security and take a loan in cash.', 'It can fund something else while you stay invested.', 'Here $50,000 of shares backs a $15,000 loan.'],
    picture: 'lvr',
    how: [
      ['List what you own', 'Large, often-traded shares count for more.'],
      ['Ask what they will lend', 'Each lender sets a limit on each share.'],
      ['Sign the shares over as security', 'You still own them, but the lender can stop a sale.'],
      ['Take the cash and pay interest', 'Interest runs until the loan is repaid.'],
    ],
    look: [
      ['The gap to the limit', 'Here the loan is 30%, and the limit is 50%.'],
      ['Fixed or changing rate', 'At 9%, $15,000 costs $1,350 a year.'],
      ['One share or many', 'One share as security can fall fast.'],
      ['What the cash is for', ['It sets whether the interest can be claimed.', 'Ask a tax adviser.']],
    ],
    examples: [
      { name: 'Shares stay flat for a year', why: 'You had the cash, and kept the shares.', result: '-$1,350', good: false },
      { name: 'Shares fall 40%', why: ['$30,000 of shares behind $15,000.', 'At the limit.'], result: 'Margin call', good: false },
    ],
    wrong: 'Falls in shares and hard times often come together, just when cash is short.',
    also: { title: 'When a company does it', words: ['A company can raise money by making new shares.', 'It owes no interest, but each old share is then a smaller slice.', '100 shares become 120, so 10% becomes 8.3%.'] },
    lesson: lessonLink('orders-and-instruments', 'margin-loans'),
  },
];

/** What the listed funds have returned, side by side. */
export const ETF_LIST_PAGE = '/education/etf-list';

export const wayHref = (id: string): string => `/education/ways/${id}`;

export function namedWay(id: string): Way | undefined {
  return WAYS.find((way) => way.id === id);
}
