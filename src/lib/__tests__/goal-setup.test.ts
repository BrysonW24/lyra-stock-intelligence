import { describe, expect, it } from 'vitest';
import { GoalPlanInput } from '../goal-input';
import { draftFrom, goalDays, parseAmount, pathPoints, readDraft, tidyBox, waysToLower, type GoalDraft } from '../goal-setup';

const TODAY = '2026-06-24';
const draft = (over: Partial<GoalDraft> = {}): GoalDraft => ({ kind: 'amount', target: 'A$250,000', by: '2034-06-30', haveNow: '82,000', addMonthly: '500', ...over });
const planOf = (over: Partial<GoalDraft> = {}) => {
  const read = readDraft(draft(over), TODAY, 'AUD');
  if (read.state !== 'plan') throw new Error(JSON.stringify(read.errors));
  return read;
};

describe('the boxes', () => {
  it('read an amount however it is written', () => {
    expect(['250000', 'A$250,000', 'US$250,000', '$1.50', ' 1,000 ', '.5'].map(parseAmount)).toEqual([250_000, 250_000, 250_000, 1.5, 1000, 0.5]);
    expect(['', 'lots', '-5', '1.234', '1e5', '9999999999999'].map(parseAmount)).toEqual([null, null, null, null, null, null]);
    // Cents written with a comma are not thousands.
    expect(['350,50', '1,00'].map(parseAmount)).toEqual([null, null]);
  });
  it('keep the day that was chosen, and no day when none was', () => {
    expect(planOf({ by: '2034-06-15' }).plan.targetDate).toBe('2034-06-15');
    expect(planOf({ by: '' }).plan.targetDate).toBeNull();
  });
  it('offer from tomorrow to as far ahead as the save takes, and take both ends', () => {
    const { min, max } = goalDays(TODAY);
    expect([min, max]).toEqual(['2026-06-25', '2126-06-24']);
    for (const by of [min, max]) {
      const { kind, targetValue, targetDate, startAmount, startDate, monthlyAddition } = planOf({ by }).plan;
      expect(GoalPlanInput.safeParse({ kind, targetValue, targetDate, startAmount, startDate, monthlyAddition, additionDay: 24 }).success).toBe(true);
    }
  });
  it('are written the same way once left, and left alone when they make no sense', () => {
    expect(tidyBox('target', draft({ target: '250000' }), 'AUD')).toBe('A$250,000');
    expect(tidyBox('target', draft({ kind: 'yearly_rate', target: '8' }), 'AUD')).toBe('8%');
    expect(tidyBox('by', draft({ by: '2034-06-15' }), 'AUD')).toBe('2034-06-15');
    expect(tidyBox('haveNow', draft({ haveNow: 'lots' }), 'AUD')).toBe('lots');
  });
  it('say what is wrong, and wait while a target is missing', () => {
    expect(readDraft(draft({ target: '' }), TODAY, 'AUD')).toEqual({ state: 'waiting', errors: {} });
    expect(readDraft(draft({ target: '0', by: 'soon', haveNow: 'x', addMonthly: '-1' }), TODAY, 'AUD')).toMatchObject({ state: 'waiting', errors: { target: expect.any(String), by: expect.any(String), haveNow: expect.any(String), addMonthly: expect.any(String) } });
    expect(readDraft(draft({ by: TODAY }), TODAY, 'AUD')).toMatchObject({ errors: { by: 'Choose a later day.' } });
    expect(readDraft(draft({ by: '2126-06-25' }), TODAY, 'AUD')).toMatchObject({ errors: { by: 'Choose a day in the next 100 years.' } });
    expect(readDraft(draft({ kind: 'yearly_rate', target: '140%' }), TODAY, 'AUD')).toMatchObject({ errors: { target: expect.stringContaining('100') } });
  });
  it('make a goal the account will take, with a date or without one', () => {
    for (const over of [{}, { by: '' }, { kind: 'yearly_rate' as const, target: '8%' }, { haveNow: '', addMonthly: '' }]) {
      const { kind, targetValue, targetDate, startAmount, startDate, monthlyAddition } = planOf(over).plan;
      expect(GoalPlanInput.safeParse({ kind, targetValue, targetDate, startAmount, startDate, monthlyAddition, additionDay: 24 }).success).toBe(true);
    }
  });
});

describe('the answer', () => {
  // The drawing says 10.2%: it counts to the start of June, and "by Jun 2034" runs to the end of it.
  it("is the drawing's own sum", () => {
    const { read } = planOf();
    expect(read).toMatchObject({ status: 'needs', paidIn: 130_000, fromGrowth: 120_000 });
    expect(read.yearlyPct).toBeCloseTo(10.13, 2);
  });
  it('draws the path to the target over the money put in', () => {
    const points = pathPoints(planOf())!;
    expect(points[0]).toEqual({ at: 0, path: 82_000, paidIn: 82_000 });
    expect(points.at(-1)!.path).toBeCloseTo(250_000, 0);
    expect(points.at(-1)!.paidIn).toBe(130_000);
    expect(pathPoints(planOf({ by: '' }))).toBeNull();
  });
  it('offers a later date and a smaller figure only for a very high rate, and each one lowers it', () => {
    expect(waysToLower(planOf().plan)).toEqual([]);
    const ways = waysToLower(planOf({ target: '1,000,000', by: '2031-06-30' }).plan);
    expect(ways.map((way) => way.name)).toEqual([expect.stringMatching(/^Jun 20\d\d instead$/), expect.stringMatching(/^A\$[\d,]+ instead$/)]);
    for (const way of ways) expect(planOf({ target: '1,000,000', by: '2031-06-30', ...way.fill }).read.veryHigh).toBe(false);
  });
});

describe('draftFrom', () => {
  const have = { amount: 91_400.4, currency: 'AUD', note: null, empty: false, uncounted: false };
  it('opens on the saved goal with what they have now', () => {
    const goal = { kind: 'amount' as const, targetValue: 250_000, targetDate: '2034-06-30', startAmount: 82_000, startDate: TODAY, monthlyAddition: 500, additionDay: 5, currency: 'AUD' };
    expect(draftFrom({ goal, currency: 'AUD', haveNow: have, monthly: 200, figure: 1 })).toEqual({ kind: 'amount', target: 'A$250,000', by: '2034-06-30', haveNow: 'A$91,400', addMonthly: 'A$500' });
    expect(draftFrom({ goal, currency: 'USD', haveNow: null, monthly: 200, figure: 1 })).toMatchObject({ target: '', haveNow: '', addMonthly: 'US$200' });
    expect(draftFrom({ goal: { ...goal, kind: 'yearly_rate', targetValue: 8 }, currency: 'AUD', haveNow: have, monthly: null, figure: null }).target).toBe('8%');
  });
  it('opens the monthly amount empty where nothing is added, as it was left', () => {
    const goal = { kind: 'amount' as const, targetValue: 250_000, targetDate: null, startAmount: 82_000, startDate: TODAY, monthlyAddition: 0, additionDay: 5, currency: 'AUD' };
    expect(draftFrom({ goal, currency: 'AUD', haveNow: null, monthly: null, figure: null })).toMatchObject({ by: '', addMonthly: '' });
  });
  it('fills what the account knows on a first goal, and leaves the rest blank', () => {
    expect(draftFrom({ goal: null, currency: 'AUD', haveNow: have, monthly: null, figure: 50_000 })).toEqual({ kind: 'amount', target: 'A$50,000', by: '', haveNow: 'A$91,400', addMonthly: '' });
    expect(draftFrom({ goal: null, currency: 'AUD', haveNow: { ...have, amount: 0, empty: true }, monthly: null, figure: null }).haveNow).toBe('');
  });
});
