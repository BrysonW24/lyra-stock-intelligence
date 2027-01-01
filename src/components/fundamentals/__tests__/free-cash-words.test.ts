/** Free cash beside profit: a share only where there is one, and a missing figure never called nought. Made-up figures. */
import { expect, it } from 'vitest';
import { freeCashWords, usdWords } from '../free-cash-words';

const say = (netIncome: number | null, freeCashFlow: number | null, bank?: true) => freeCashWords({ netIncome, freeCashFlow, bank });

it('says how much free cash there was for each dollar of profit', () => {
  expect(say(5.2e9, 3.9e9).title).toBe('75 cents of free cash for each dollar of profit');
  expect(say(5.2e9, 3.9e9).also).toBe('Profit can include a part of the business sold that year.');
  expect(say(5e9, 6e9)).toEqual({ title: 'US$1.20 of free cash for each dollar of profit', note: 'One year can be lifted by customers paying early.' });
  expect(say(5e9, 5e9).title).toBe('US$1.00 of free cash for each dollar of profit');
  expect(say(5e9, 5e7).title).toBe('1 cent of free cash for each dollar of profit');
  expect(say(5e9, 1e6).title).toBe('Less than 1 cent of free cash for each dollar of profit');
});

it('gives no share for a loss, for cash going out, or for nought', () => {
  expect(say(5.2e9, -0.8e9).title).toBe('It used up cash while making a profit');
  expect(say(-0.6e9, 1.1e9)).toEqual({ title: 'It made a loss, so there is no share to show', note: 'Free cash can be above nought in a year with a loss.' });
  expect(say(-0.6e9, -1e9).note).toBe('It used up cash as well.');
  expect(say(0, 1e9).title).toBe('It made no profit, so there is no share to show');
  expect(say(5e9, 0).title).toBe('No cash was left from its profit');
});

it('says what is missing, and why a bank has none', () => {
  expect(say(5.2e9, null).title).toBe('Free cash is not known');
  expect(say(null, 1e9).title).toBe('Profit is not known');
  expect(say(5.2e9, null, true).title).toBe('Free cash is not worked out for a bank');
});

it('writes an amount with its size and its sign in words', () => {
  expect([5.2e9, -0.8e9, 132e9, 999.96e6, 1.5e12, 420e6].map((value) => usdWords(value))).toEqual(['US$5.2bn', 'minus US$800m', 'US$132bn', 'US$1.0bn', 'US$1.50tn', 'US$420m']);
  // Two figures read side by side are in one size, unless the smaller would show as nought.
  expect([usdWords(-0.8e9, 5.2e9), usdWords(5.2e9, -0.8e9), usdWords(4e6, 5.2e9)]).toEqual(['minus US$0.8bn', 'US$5.2bn', 'US$4.0m']);
});
