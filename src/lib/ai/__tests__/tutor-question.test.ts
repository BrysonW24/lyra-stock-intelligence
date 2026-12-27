/** Which questions the tutor takes, and which answers of its own a model is never sent. */
import { describe, expect, it } from 'vitest';
import { learnStarters } from '@/components/chat/starters';
import { quotesBook, tutorAsked, withoutBookTurns, type TutorBook, type TutorCardData } from '@/lib/ai/tutor-question';

describe('the questions the tutor takes', () => {
  it.each([
    ['Explain a lesson with my holdings', { kind: 'explain', about: '' }],
    ['Explain risk comes first with my holdings', { kind: 'explain', about: 'risk comes first' }],
    ['Quiz me on what I have learned', { kind: 'quiz', about: '' }],
    ['Quiz me on RSI in plain words', { kind: 'quiz', about: 'RSI in plain words' }],
    ['Quiz me on this', { kind: 'quiz', about: '', last: 'same' }],
    ['Next question', { kind: 'quiz', about: '', last: 'next' }],
    ['What should I learn next?', { kind: 'next' }],
    ['Trial an idea with pretend money', { kind: 'trial', name: '' }],
    ['please trial CRWD with pretend money.', { kind: 'trial', name: 'CRWD' }],
    ['Try a size with pretend money', { kind: 'trial', name: '', last: 'same' }],
  ])('%s', (question, asked) => expect(tutorAsked(question)).toEqual(asked));

  it.each(['What is RSI?', 'Explain my holdings', 'Explain NVDA', 'Try again', 'Test NVDA', 'How are my holdings doing?', 'Should I learn to code next?'])('leaves "%s" to Ask', (question) => expect(tutorAsked(question)).toBeNull());

  it('takes each one it offers on Learn, and offers no lesson on holdings to someone with none to read', () => {
    const asks = (holds: boolean) => learnStarters({ holds }).map(({ q }) => q);
    expect(asks(true)).toEqual(['Explain a lesson with my holdings', 'Quiz me on what I have learned', 'What should I learn next?', 'Trial an idea with pretend money']);
    expect(asks(false)).toEqual(asks(true).slice(1));
    for (const question of asks(true)) expect(tutorAsked(question), question).not.toBeNull();
  });
});

describe('what goes to a model', () => {
  const book: TutorBook = { parts: [], held: 0, currency: 'AUD', notes: [], rsi: 0, newSignal: false, readAt: '2026-12-24T10:41:00.000Z' };
  const explain: TutorCardData = { kind: 'explain', heading: 'h', words: 'your biggest holding', book, fall: 5, loss: 1, lesson: { id: 'l', title: 'L', href: '/l' } };
  const next = (readAt?: string): TutorCardData => ({ kind: 'next', heading: 'h', rows: [], done: 0, of: 1, notes: [], ...(readAt ? { readAt } : {}) });

  it('knows an answer that says something of the reader\'s holdings from one that does not', () => {
    expect([explain, next(book.readAt), next(), undefined].map(quotesBook)).toEqual([true, true, false, false]);
  });

  it('leaves out that answer and the question before it, and keeps the rest in order', () => {
    const turns = [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4, tutor: explain }, { n: 5 }, { n: 6, tutor: next() }];
    expect(withoutBookTurns<{ n: number; tutor?: TutorCardData }>(turns).map(({ n }) => n)).toEqual([1, 2, 5, 6]);
  });
});
