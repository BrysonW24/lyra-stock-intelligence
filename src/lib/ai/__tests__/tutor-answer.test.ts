/** The tutor's answers. Every figure is a sum on the holding given, and every question is a lesson's own. */
import { describe, expect, it } from 'vitest';
import { explainReply, lastTutored, nextReply, questionOf, quizAt, quizReply, trialReply } from '@/lib/ai/tutor-answer';
import type { TutorBook, TutorCardData } from '@/lib/ai/tutor-question';
import type { LearnProgress } from '@/lib/learn-progress';
import { LESSON_COUNT, TRACKS } from '@/lib/lessons';

const LESSONS = TRACKS.flatMap((track) => track.lessons.map((lesson, index) => ({ track, lesson, n: index + 1 })));
const book: TutorBook = {
  parts: [{ symbol: 'AAAX', share: 41.2, value: 35_424.4 }, { symbol: 'BBBX', share: 30, value: 25_800 }, { symbol: 'CCCX', share: 28.8, value: 24_775 }],
  held: 3, currency: 'AUD', notes: [], past: '41', rsi: 2, newSignal: true, readAt: '2026-12-24T10:41:00.000Z',
};
const done = (...ids: string[]): LearnProgress => ({ v: 1, done: Object.fromEntries(ids.map((id, at) => [id, `2026-12-${String(at + 1).padStart(2, '0')}`])) });
const card = <K extends TutorCardData['kind']>(kind: K, reply: { tutor?: TutorCardData } | null) => {
  if (reply?.tutor?.kind !== kind) throw new Error(`no ${kind} card`);
  return reply.tutor as Extract<TutorCardData, { kind: K }>;
};

describe('a lesson on what is held', () => {
  it('takes 5% of the figure shown for the biggest holding', () => {
    for (const about of ['', 'risk comes first', 'Risk comes first']) {
      const reply = explainReply(about, book)!;
      expect(card('explain', reply)).toMatchObject({ fall: 5, loss: 1771, words: 'your biggest holding', lesson: { title: 'Risk comes first' } });
      expect(reply.said).toContain('AAAX is 41% of the portfolio, worth A$35,424.');
      expect(reply.said).toContain('A fall to an exit 5% below the price would lose A$1,771.');
      expect(reply.suggestions).toEqual(['Quiz me on this', 'Try a size with pretend money']);
    }
  });

  it('calls nothing the biggest, or the whole portfolio, while a name is left out', () => {
    const reply = explainReply('', { ...book, held: 4 })!;
    expect(reply.text).toContain('Here it is on the biggest holding Lyra could count.');
    expect(reply.said).toContain('AAAX is 41% of what Lyra could count');
    expect(explainReply('', { ...book, held: 1, parts: book.parts.slice(0, 1) })!.text).toContain('Here it is on your one holding.');
  });

  it('says plainly when nothing is held and when it could not be read, with no card', () => {
    const none = { ...book, parts: [], held: 0 };
    expect(explainReply('', none)!.link?.href).toBe('/portfolio');
    expect([none, null].map((read) => explainReply('', read)!.tutor)).toEqual([undefined, undefined]);
    expect(explainReply('', { ...none, held: 1, unread: 'Lyra has no price for what you hold just now.' })!.text).toContain('Lyra has no price for what you hold just now.');
    expect(explainReply('', null)!.text).toContain('Lyra could not read your portfolio just now.');
  });

  it('leaves every other lesson to Ask', () => {
    expect(explainReply('RSI in plain words', book)).toBeNull();
    expect(explainReply('zebra crossings', book)).toBeNull();
  });
});

describe('a quiz', () => {
  it('asks a lesson\'s own question, with its own right answer and no made-up person or company', () => {
    let asked = 0;
    for (const place of LESSONS) {
      const question = questionOf(place);
      if (!question) continue;
      asked += 1;
      const own = place.lesson.cards.flatMap((one) => (one.kind === 'question' ? [one.right] : []));
      expect(own, place.lesson.id).toContain(question.right);
      expect(question.answers.filter(({ value }) => value === question.right), place.lesson.id).toHaveLength(1);
      expect(question.answers.every(({ why }) => why.length > 0), place.lesson.id).toBe(true);
      expect(JSON.stringify(question), place.lesson.id).not.toContain('Harbour Bakery');
    }
    expect(asked).toBeGreaterThan(LESSON_COUNT / 2);
  });

  it('starts with the lesson that was named, then ones finished here, three at most', () => {
    const quiz = card('quiz', quizReply('Risk comes first', done('what-a-share-is', 'price-and-momentum', 'rsi-in-plain-words'), 0));
    expect(quiz.questions.map(({ id }) => id)).toEqual(['risk-comes-first', 'what-a-share-is', 'price-and-momentum']);
    expect(quiz.questions[0]).toMatchObject({ line: 'An exit sits 5% below the price, and the most to lose is $100. How much can go in?', right: '2000' });
    expect(quiz.questions[0]!.answers.find(({ value }) => value === '2000')).toMatchObject({ label: '$2,000', why: '5% of $2,000 is $100.' });
    expect([quiz.at, quiz.picked]).toEqual([0, null]);
  });

  it('asks only about finished lessons when none is named, a different three on another day', () => {
    const five = done('what-a-share-is', 'price-and-momentum', 'rsi-in-plain-words', 'macd-in-plain-words', 'risk-comes-first');
    const on = (day: number) => card('quiz', quizReply('', five, day)).questions.map(({ id }) => id);
    expect(on(0)).toEqual(['what-a-share-is', 'price-and-momentum', 'rsi-in-plain-words']);
    expect(on(1)).toEqual(['macd-in-plain-words', 'risk-comes-first', 'what-a-share-is']);
    expect(on(5)).toEqual(on(0));
  });

  it('offers the first lesson to someone who has finished none', () => {
    const reply = quizReply('', done(), 0)!;
    expect([reply.tutor, reply.link?.label]).toEqual([undefined, 'Start What a share is']);
  });

  it('goes to Ask when the words name no lesson', () => expect(quizReply('zebra crossings', done('what-a-share-is'), 0)).toBeNull());

  it('offers the next question while there is one, then the next lesson', () => {
    const { questions } = card('quiz', quizReply('Risk comes first', done('what-a-share-is'), 0));
    expect(quizAt(questions, 0).suggestions).toEqual(['Next question']);
    expect(quizAt(questions, 1)).toMatchObject({ suggestions: ['What should I learn next?'], link: { label: 'Open the lesson', href: questions[1]!.href } });
  });
});

describe('what to learn next', () => {
  it('gives three lessons with the fact each fits', () => {
    const reply = nextReply(done(), book, true);
    const next = card('next', reply);
    expect(next.heading).toBe('Three lessons fit what you hold and watch.');
    expect(next.rows.map(({ title, why }) => [title, why])).toEqual([
      ['Risk comes first', 'One share is 41% of your portfolio'],
      ['RSI in plain words', 'RSI is on two names you watch'],
      ['The track record', 'A name you hold has a new signal'],
    ]);
    expect([next.done, next.of, next.readAt]).toEqual([0, LESSON_COUNT, book.readAt]);
    expect(reply.link?.label).toBe('Start Risk comes first');
  });

  it('never offers one that is finished, and says so when the rest are only next in order', () => {
    const next = card('next', nextReply(done('risk-comes-first', 'what-a-share-is'), { ...book, newSignal: false }, true));
    expect(next.heading).toBe('Three lessons to take next.');
    expect(next.rows.map(({ title, why }) => [title, why])).toEqual([
      ['RSI in plain words', 'RSI is on two names you watch'],
      ['Price and momentum', 'Lesson 2 in Lyra itself'],
      ['MACD in plain words', 'Lesson 4 in Lyra itself'],
    ]);
    expect(next.done).toBe(2);
  });

  it('gives no reason from holdings nobody read, and says why', () => {
    const visitor = card('next', nextReply(done(), null, false));
    expect([visitor.readAt, visitor.notes]).toEqual([undefined, ['Sign in and Lyra also looks at what you hold.']]);
    expect(card('next', nextReply(done(), null, true)).notes).toEqual(['Lyra could not read your portfolio just now, so these are in order.']);
  });

  it('says so when every lesson is finished', () => {
    const reply = nextReply(done(...LESSONS.map(({ lesson }) => lesson.id)), book, true);
    expect([reply.tutor, reply.suggestions]).toEqual([undefined, ['Quiz me on what I have learned']]);
    expect(reply.text).toContain(`all ${LESSON_COUNT} lessons`);
  });
});

describe('a pretend trade, and "this"', () => {
  const trial = { symbol: 'AAAX', company: 'Alpha', shares: 10, price: 'US$388.00', total: 'US$3,880', from: 'Yahoo Finance, Thu 24 Dec' };

  it('says it is filled in and not placed, or why there is none and how to name one', () => {
    expect(trialReply(trial, []).said).toContain('filled in and not placed: 10 shares at about US$388.00, US$3,880 of pretend money');
    const none = trialReply(null, ['AAAX has no score yet, so there is nothing to check it on.']);
    expect(none.tutor).toBeUndefined();
    expect(none.text.split('\n')).toEqual(['AAAX has no score yet, so there is nothing to check it on.', 'Type a ticker Lyra scans, like this:', 'Trial NVDA with pretend money']);
  });

  it('reads the last card for the lesson and the company it was about', () => {
    const explained = explainReply('', book)!.tutor;
    expect(lastTutored([explained, undefined])).toMatchObject({ lesson: 'Risk comes first', symbol: 'AAAX', quiz: null });
    expect(lastTutored([explained, trialReply(trial, []).tutor])).toMatchObject({ lesson: '', symbol: 'AAAX' });
    expect(lastTutored([])).toEqual({ lesson: '', symbol: '', quiz: null });
  });
});
