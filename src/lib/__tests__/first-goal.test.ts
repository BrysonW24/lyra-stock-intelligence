import { describe, expect, it } from 'vitest';
import { figureNotRead, goalState } from '@/lib/first-goal';

const goal = { kind: 'amount' as const, targetValue: 250_000, targetDate: '2034-06-30', startAmount: 82_000, startDate: '2026-06-24', monthlyAddition: 500, additionDay: 24, currency: 'AUD' };
const settings = { fromProfile: true, baseCurrency: 'AUD', goalTargetAmount: null };

describe('what Home and Account say about a goal', () => {
  it('says a goal is saved, whatever else was read', () => {
    expect(goalState({ saved: { state: 'saved', goal }, money: { unread: true }, solo: false })).toEqual({ state: 'saved', goal });
  });

  it('says there is none only when that is what was read', () => {
    expect(goalState({ saved: { state: 'none' }, money: settings, solo: false })).toEqual({ state: 'none' });
    // An account that has answered nothing in setup has no settings row, and no goal.
    expect(goalState({ saved: { state: 'none' }, money: null, solo: false })).toEqual({ state: 'none' });
  });

  it.each([
    ['the goal', { state: 'unread' as const }, settings],
    ['the settings that keep an older dollar goal', { state: 'none' as const }, { unread: true }],
    ['only the older dollar goal', { state: 'none' as const }, { ...settings, goalUnread: true }],
  ])('never says there is none when %s could not be read', (_what, saved, money) => {
    expect(goalState({ saved, money, solo: false })).toEqual({ state: 'unread' });
  });

  it('reads settings that answered, with only the currency missed, as read', () => {
    expect(figureNotRead({ fromProfile: true, unread: true })).toBe(false);
    expect(figureNotRead({ unread: true })).toBe(true);
    expect(figureNotRead(null)).toBe(false);
  });

  it('counts the older dollar figure as a goal, with the currency it is in', () => {
    expect(goalState({ saved: { state: 'none' }, money: { ...settings, goalTargetAmount: 120_000 }, solo: false })).toEqual({ state: 'figure', amount: 120_000, currency: 'AUD' });
    expect(goalState({ saved: { state: 'none' }, money: { ...settings, goalTargetAmount: 0 }, solo: false })).toEqual({ state: 'none' });
  });

  it('says signed out for someone with no account, and Solo before anything else', () => {
    expect(goalState({ saved: { state: 'signed_out' }, money: null, solo: false })).toEqual({ state: 'signed_out' });
    expect(goalState({ saved: { state: 'signed_out' }, money: null, solo: true })).toEqual({ state: 'solo' });
    expect(goalState({ saved: { state: 'saved', goal }, money: settings, solo: true })).toEqual({ state: 'solo' });
  });
});
