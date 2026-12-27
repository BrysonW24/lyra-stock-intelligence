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
    'How do I make a goal?',
    'Where can I create a new goal?',
    'How in Lyra do I set a goal?',
    'Where do I set my goal? I looked on Home and could not find it.',
    'How do I change my goal amount?',
    'How do I set a goal in the app?',
    'where do we update our goal',
    'Where would I find my goal?',
    'Where do I go to set my goal?',
    'Where can I look to change my goal?',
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
    // About the reader's own figures: these go on to the model (Lyra-check-a, 27 Dec 2026).
    'How much do I need to add to make my goal?',
    'How would selling NVDA change my goal?',
    'How can I make my goal by 2030?',
    'How much should I add each month to reach my goal?',
    'How long until I make my goal?',
    'How does a 10% drop change my goal?',
    'How could a rate cut change my goal date?',
    'How will adding A$200 a month change my goal?',
    'How can I add to my goal faster?',
    'Where would I be against my goal if NVDA halves?',
    // "Make my goal" means reach it.
    'How do I make my goal?',
    'I want to make my goal.',
    // The question goes on past the goal, so it is about more than the way in.
    'How do I change my goal so I reach it by 2030?',
    'How should I change my goal if I add A$500 a month?',
    'How do I set a goal that is realistic for my portfolio?',
    'Where is my goal heading by 2030?',
    // "How high", "how much": a figure is asked for.
    'How high should I set my goal?',
    'How much would I need to change my goal by?',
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
