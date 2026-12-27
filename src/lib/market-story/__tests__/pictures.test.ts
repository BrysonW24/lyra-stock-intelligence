/**
 * The figures behind /story's pictures (market-story-v3.html): which closes make the yield's 30-day line,
 * and what the row says beside it. A part that was not read is left out, never filled.
 */
import { describe, expect, it } from 'vitest';
import { lastThirtyDays, yieldHasLine, yieldText, yieldWords, type StoryYield } from '@/lib/market-story/pictures';

// Thursday 24 Dec 2026, 9:30am in Sydney: the session of Wednesday 23 Dec has closed.
const NOW = new Date('2026-12-23T22:30:00Z');

const tenYear: StoryYield = {
  level: 4.31,
  changePct: 0.8,
  day: '2026-12-23',
  readAt: '2026-12-23T22:05:00Z',
  closes: [4.1, 4.2, 4.31],
  from: '2026-11-24',
  to: '2026-12-23',
};

describe('the closes of the last 30 days', () => {
  it('keeps the days up to 30 before the newest and drops what is older', () => {
    const days = ['2026-11-10', '2026-11-23', '2026-11-24', '2026-12-22', '2026-12-23'];
    expect(lastThirtyDays(days, [4, 4.1, 4.2, 4.3, 4.31])).toEqual({ closes: [4.1, 4.2, 4.3, 4.31], from: '2026-11-23', to: '2026-12-23' });
  });

  it('is no line under two closes', () => {
    expect(lastThirtyDays([], [])).toBeNull();
    expect(lastThirtyDays(['2026-12-23'], [4.31])).toBeNull();
    // The one older close is outside the 30 days, so one point is left.
    expect(lastThirtyDays(['2026-10-01', '2026-12-23'], [4, 4.31])).toBeNull();
  });

  it('skips a close that is not a figure, or whose day is not a day', () => {
    expect(lastThirtyDays(['2026-12-21', '2026-12-22', '2026-12-23'], [4.2, Number.NaN, 4.31])).toEqual({ closes: [4.2, 4.31], from: '2026-12-21', to: '2026-12-23' });
    expect(lastThirtyDays(['not a day', '2026-12-23'], [4.2, 4.31])).toBeNull();
  });
});

describe('the words beside the yield', () => {
  it('say which way it went on its own day, and that 30 days are shown', () => {
    expect(yieldWords(tenYear, NOW)).toEqual({ moved: 'Rose on Wednesday', span: '30 days shown' });
    expect(yieldWords({ ...tenYear, changePct: -0.8 }, NOW).moved).toBe('Fell on Wednesday');
    expect(yieldWords({ ...tenYear, changePct: 0.01 }, NOW).moved).toBe('Flat on Wednesday');
  });

  it('name the two days when the recorded closes do not reach back most of 30 days', () => {
    expect(yieldWords({ ...tenYear, closes: [4.2, 4.31], from: '2026-12-14', to: '2026-12-23' }, NOW).span).toBe('14 Dec to Wed 23 Dec');
  });

  it('say nothing of a direction that was not read, and nothing of a line that is not drawn', () => {
    const bare: StoryYield = { ...tenYear, changePct: null, closes: [], from: null, to: null };
    expect(yieldWords(bare, NOW)).toEqual({ moved: '', span: null });
    expect(yieldHasLine(bare)).toBe(false);
    expect(yieldHasLine(tenYear)).toBe(true);
  });

  it('print the yield to two places', () => {
    expect(yieldText(4.3)).toBe('4.30%');
    expect(yieldText(4.314)).toBe('4.31%');
  });
});
