import { describe, expect, it } from 'vitest';
import { alongBar, goalSize, LIMIT_AT, overLimit, sizePct, sizeWords, watchSize, type GoalSize } from '@/lib/goal-size';
import type { SavedGoal } from '@/lib/goal-input';

/** A path that grows by what is added each month and nothing else: A$89,100 on 25 Dec 2026. */
const goal: SavedGoal = { kind: 'amount', targetValue: 101_100, targetDate: '2027-12-25', startAmount: 77_100, startDate: '2025-12-25', monthlyAddition: 1_000, additionDay: 25, currency: 'AUD' };
const now = { amount: 91_400, currency: 'AUD', note: null, whole: true, empty: false, uncounted: false };
const asked: Parameters<typeof goalSize>[0] = {
  symbol: 'VRT', goal, now, value: 0, cash: 5_000, maxPositionPct: 15, fallLimit: { state: 'set', pct: 20 }, fall: { pct: 21, source: 'The worst of 212 setups like it, over 20 trading days.' }, today: '2026-12-25',
};
const made = (over: Partial<typeof asked> = {}): GoalSize => {
  const size = goalSize({ ...asked, ...over });
  if (typeof size === 'string') throw new Error(size);
  return size;
};

describe('what one share would mean for a goal', () => {
  it('adds up as the drawing does: 5.5% in the share, 1.1% off the whole, A$1,250 ahead', () => {
    const size = made();
    const { share, drop } = sizeWords(size);
    expect(share).toMatchObject({ name: 'Your A$5,000 cash in this share', figure: '5.5%' });
    expect(drop).toMatchObject({ name: 'If it fell 21%', figure: '1.1%' });
    expect(size.fall?.path).toBe('That fall leaves you A$1,250 ahead of your path.');
  });

  it('counts what they hold of it already, in the share and in the fall', () => {
    const size = made({ value: 20_000 });
    expect(sizePct(size.sharePct)).toBe('27.4%');
    expect(size.holds).toBe(true);
    // 21% of A$25,000 is A$5,250, which leaves A$86,150 against A$89,100.
    expect(size.fall?.path).toBe('That fall leaves you A$2,950 behind your path.');
    expect(sizeWords(size).share.said).toContain('with what you hold of it now');
  });

  it('says when the fall still leaves them at their goal, and nothing of a path in another currency', () => {
    expect(made({ now: { ...now, amount: 110_000 } }).fall?.path).toBe('That fall still leaves you at your goal.');
    expect(made({ goal: { ...goal, currency: 'USD' } }).fall?.path).toBeNull();
  });

  it("names Lyra's limit as Lyra's where they set none, and never guesses a fall limit", () => {
    const size = made({ maxPositionPct: null, fallLimit: { state: 'none' } });
    expect(size.limit).toEqual({ pct: 20, own: false });
    expect(size.fall?.limitPct).toBeNull();
    expect(sizeWords(size).share.said).toContain("against Lyra's limit of 20%.");
    expect(sizeWords(size).drop?.said).not.toContain('limit');
    expect(made({ fallLimit: { state: 'unread' } }).fall).toMatchObject({ limitPct: null, limitUnread: true });
  });

  it('makes no sum on a total that leaves something out, or with no cash to put in', () => {
    expect(goalSize({ ...asked, now: { ...now, whole: false } })).toBe('not_whole');
    expect(goalSize({ ...asked, now: { ...now, uncounted: true } })).toBe('not_whole');
    expect(goalSize({ ...asked, cash: 0 })).toBe('no_cash');
    expect(goalSize({ ...asked, cash: null })).toBe('no_cash');
    expect(goalSize({ ...asked, now: { ...now, currency: '' } })).toBe('no_currency');
  });

  it('keeps the share where no past fall was read', () => {
    const size = made({ fall: null });
    expect(size.fall).toBeNull();
    expect(sizeWords(size).drop).toBeNull();
  });
});

describe('a bar with its limit half way', () => {
  it('reaches the mark at the limit, and stops at the end past twice of it', () => {
    expect(alongBar(15, 15)).toBe(LIMIT_AT);
    expect(alongBar(7.5, 15)).toBe(LIMIT_AT / 2);
    expect(alongBar(80, 15)).toBe(1);
  });

  it('is over its limit only where the figures printed say so', () => {
    expect([[15, 15], [15.04, 15], [15.06, 15], [14.9, 15]].map(([pct, limit]) => overLimit(pct!, limit!))).toEqual([false, false, true, false]);
  });

  it('never writes a share above nothing as 0%', () => {
    expect([0, 0.02, 5.47, 15, 100].map(sizePct)).toEqual(['0%', 'under 0.1%', '5.5%', '15%', '100%']);
  });
});

describe('Ones to watch against their own limit', () => {
  const book = { cash: 5_000, total: 91_400, currency: 'AUD', whole: true, maxPositionPct: 15 };

  it('says it once, inside the limit and over it', () => {
    expect(watchSize(book)).toEqual(['Your A$5,000 cash in any one of these would be 5.5% of what you have.', 'That is inside your 15% limit.']);
    expect(watchSize({ ...book, cash: 50_000 })?.[1]).toBe('That is over your 15% limit.');
    // 15.04% is written as 15%, so it does not read as over a limit of 15%.
    expect(watchSize({ ...book, cash: 13_750 })).toEqual(['Your A$13,750 cash in any one of these would be 15% of what you have.', 'That is inside your 15% limit.']);
  });

  it('says nothing without a limit of their own, cash, or a whole total', () => {
    expect(watchSize({ ...book, maxPositionPct: null })).toBeNull();
    expect(watchSize({ ...book, cash: 0 })).toBeNull();
    expect(watchSize({ ...book, whole: false })).toBeNull();
  });
});
