import { expect, it } from 'vitest';
import { usualScoreNote, watchRuleReason } from '@/lib/watch-rule-reason';
import type { WatchlistRow } from '@/types/scanner';

const row = (targetSignalScore: number, signalScore: number) => ({ symbol: 'NVDA', targetBuyZone: 30, currentPrice: 36, signalScore, targetSignalScore }) as WatchlistRow;

it('calls the score Lyra fills in its own, and only another number the reader\'s', () => {
  expect(watchRuleReason(row(60, 55))).toContain("Score 55 is 5 short of Lyra's usual 60.");
  expect(watchRuleReason(row(60, 70))).toContain("Score 70 meets Lyra's usual 60.");
  expect(watchRuleReason(row(70, 55))).toContain('Score 55 is 15 short of your 70.');
  expect(watchRuleReason(row(70, 80))).toContain('Score 80 meets your 70.');
});

it('explains a 60 beside the rule, and says nothing beside any other score', () => {
  expect(usualScoreNote(60)).toBe(" The 60 is Lyra's usual, unless you change it.");
  expect(usualScoreNote(61)).toBe('');
});
