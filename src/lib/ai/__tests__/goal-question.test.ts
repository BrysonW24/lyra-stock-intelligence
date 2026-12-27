import { describe, expect, it } from 'vitest';
import { asksWhereGoalIsSet, goalWayIn } from '@/lib/ai/goal-question';

describe('"Where do I set my goal?"', () => {
  it.each([
    'where do I set my goal',
    'Where do I set my goal?',
    'How do I set a goal?',
    'how to change my goal',
    'Where can I put in a goal?',
    'where is my goal',
    'Where\u2019s my goal?',
    'Set a goal',
    'I want to set a goal.',
    'how do i add a money goal',
  ])('is heard in "%s"', (question) => {
    expect(asksWhereGoalIsSet(question)).toBe(true);
  });

  it.each([
    'How is my goal going?',
    'How far am I from my goal?',
    'How is NVDA set up relative to my goal?',
    'How do I reach my goal?',
    'Should I change my goal?',
    'Set a level on NVDA',
    'What is new on the radar?',
  ])('is not heard in "%s", which is about something else', (question) => {
    expect(asksWhereGoalIsSet(question)).toBe(false);
  });

  it('answers an account with the page and its link', () => {
    const way = goalWayIn({ solo: false, guest: false });
    expect(way.link).toEqual({ href: '/goal/set', label: 'Set a goal' });
    expect(way.text).toContain('Your goal has its own page.');
  });

  it('tells someone signed out that a free account keeps it', () => {
    const way = goalWayIn({ solo: false, guest: true });
    expect(way.text).toContain('Create a free account and it is saved there.');
    expect(way.link).toEqual({ href: '/auth/signup', label: 'Create a free account' });
  });

  it('says Solo keeps none, and links nowhere', () => {
    const way = goalWayIn({ solo: true, guest: false });
    expect(way.text).toContain('Solo keeps no goal.');
    expect(way.link).toBeUndefined();
  });

  it('writes one sentence to a line', () => {
    for (const reader of [{ solo: false, guest: false }, { solo: false, guest: true }, { solo: true, guest: false }]) {
      for (const line of goalWayIn(reader).text.split('\n')) expect(line.match(/[.!?](?=\s|$)/g)).toHaveLength(1);
    }
  });
});
