import { expect, it } from 'vitest';
import { WEIGHTS_VERSION, rank } from '../rank';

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

// A new weight needs a new name, and its own line of weights here.
it('is under a weights name that changes when a weight does', () => {
  const nine = Array.from({ length: 9 }, (_, i) => i);
  const weightsOf = (horizon: Parameters<typeof rank>[1]) =>
    nine.map((i) => rank([{ symbol: 'AAA', factors: nine.map((j) => (i === j ? 1 : null)) }], horizon)[0]?.coverage ?? 0);
  expect({ [WEIGHTS_VERSION]: [weightsOf('recovery'), weightsOf('six-month'), weightsOf('three-year')] }).toEqual({
    'weights-1': [
      [55, 5, 0, 0, 0, 0, 10, 10, 20],
      [25, 20, 8, 7, 3, 5, 10, 10, 12],
      [10, 40, 5, 5, 3, 8, 7, 7, 15],
    ],
  });
});
