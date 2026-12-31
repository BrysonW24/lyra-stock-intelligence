import { expect, it } from 'vitest';
import { rank } from '../rank';

it('applies each horizon without redistributing missing weight', () => {
  const rows = [{ symbol: 'AAA', factors: [1, -1] }];
  expect(rank(rows, 'recovery')[0]?.score).toBe(75);
  expect(rank(rows, 'six-month')[0]?.score).toBe(52.5);
  expect(rank(rows, 'three-year')[0]?.score).toBe(35);
  expect(rank(rows, 'three-year')[0]?.coverage).toBe(50);
});

it('keeps measured zero, drops absent or inactive evidence and resolves ties by symbol', () => {
  const rows = [
    { symbol: 'ZZZ', factors: [0] },
    { symbol: 'ABS', factors: [null, null] },
    { symbol: 'OFF', factors: [null, null, 1] },
    { symbol: 'AAA', factors: [null, 0] },
    { symbol: 'TOP', factors: Array(9).fill(1) },
    { symbol: 'LOW', factors: Array(9).fill(-1) },
  ];
  const actual = rank(rows, 'recovery');
  expect(actual.map(r => [r.symbol, r.score, r.coverage, r.rank])).toEqual([
    ['TOP', 100, 100, 1], ['AAA', 50, 5, 2], ['ZZZ', 50, 55, 3], ['LOW', 0, 100, 4],
  ]);
  expect(actual[1]?.factors.slice(0, 2)).toEqual([null, 0]);
  expect(rank([...rows].reverse(), 'recovery')).toEqual(actual);
  expect(rows[0]?.symbol).toBe('ZZZ');
});
