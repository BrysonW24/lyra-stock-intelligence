import { describe, expect, it } from 'vitest';
import { forwardTest, type ForwardTest, type Gap, type GroupResult } from '../forward-test';
import { firstCheckWords, forwardTestWords } from '../forward-test-words';

const NOTHING_SAVED = forwardTest([], 'recovery', 'v1', { closeOn: () => null, finalValue: () => null, readTo: '' });
const gap = (meanPct: number): Gap => ({ meanPct, marginPct: 1, showablePct: 2, clear: meanPct > 1 });
const result = (tested: Partial<GroupResult>, over: Partial<ForwardTest> = {}): ForwardTest => ({
  ...NOTHING_SAVED,
  from: '2027-01-04',
  tested: { ...NOTHING_SAVED.tested, ...tested },
  ...over,
});
const day = { day: '', endsOn: '', companies: 30, topFifth: 6, endedEarly: [], noStart: [], topPct: 0, averagePct: 0, fundPct: 0, overAverage: 0, overFund: 0, overPriceOnly: null };

describe('what the forward test says', () => {
  it('on the day before anything is saved', () => {
    expect(forwardTestWords(NOTHING_SAVED)).toEqual({
      headline: 'It is too early to say it works.',
      lines: ['No day has been saved yet.', 'The first check comes about 6 months after the first saved day.', 'A check can show it failing, but is unlikely to prove it works.'],
    });
  });

  it('gives each horizon its own wait', () => {
    expect([firstCheckWords('recovery'), firstCheckWords('six-month'), firstCheckWords('three-year')]).toEqual(['about 6 months', 'about 3 years', 'about 18 years']);
  });

  it('while it waits, and when prices are what is missing', () => {
    const waiting = result({ separate: [day, day], notCounted: { waiting: 9, tooFewCompanies: 0, missingPrices: 1, noFundPrice: 0 } });
    expect(forwardTestWords(waiting).lines).toEqual([
      '2 of 6 separate 20-day periods are over.',
      'The first check comes about 6 months after the first saved day.',
      '1 saved day could not be counted, because prices are missing.',
      'A check can show it failing, but is unlikely to prove it works.',
    ]);
  });

  it('names the one it is ahead of when it is behind only the other', () => {
    const behind = (average: number, fund: number) => forwardTestWords(result({ verdict: 'behind', readAt: 6, overAverage: gap(average), overFund: gap(fund) }));
    expect(behind(0.4, -1.25).headline).toBe('So far, ahead of the average company but not the index fund.');
    expect(behind(0.4, -1.25).lines[0]).toBe('The top fifth were 0.4 points ahead of the average company and 1.3 points behind the index fund, after costs and before dividends.');
    expect(behind(-0.4, 1.2).headline).toBe('So far, ahead of the index fund but not the average company.');
    expect(behind(-0.4, -1.2).headline).toBe('So far, the highest ranked companies have not done better.');
  });

  it('when it is ahead, with luck said wherever luck is possible', () => {
    const read = { readAt: 12, overAverage: gap(2), overFund: gap(3) };
    expect(forwardTestWords(result({ verdict: 'ahead, could be luck', ...read })).headline).toBe('Ahead so far, but it could be luck.');
    const ahead = forwardTestWords(result({ verdict: 'ahead', ...read }));
    expect(ahead.headline).toBe('Ahead so far, by more than luck usually explains.');
    expect(ahead.lines[1]).toBe('Read over 12 separate 20-day periods.');
    expect(ahead.lines.at(-1)).toBe('A check can show it failing, but is unlikely to prove it works.');
  });
});
