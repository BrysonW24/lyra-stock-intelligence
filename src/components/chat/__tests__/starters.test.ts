/** Ask's three starters come from what it can read for the reader, and none is about the score (ask-next-steps-v3.html, C1 and C2). */
import { describe, expect, it } from 'vitest';
import { figureStarters, pageStarters, starterQuestions, startersFor, type StarterReader } from '@/components/chat/starters';
import { addRequest } from '@/lib/ai/add-request';
import { asksForAdvice } from '@/lib/ai/advice-question';
import { alertRequest } from '@/lib/ai/alert-request';
import { asksHowBookWent } from '@/lib/ai/answer-pictures';
import { askedTopic } from '@/lib/ai/figures-topics';
import { asksForIdeas } from '@/lib/ai/idea-question';
import { lookupPlan } from '@/lib/ai/small-company-lookups';

const asks = (watches: boolean, holds = false) => starterQuestions({ watches, holds }).map((starter) => starter.q);
const DAY = 'What moved my portfolio today?';
const PLAN = 'Is any holding past its stop or target?';
const LEVEL = 'Which names on my watchlist are closest to their level?';

describe('the starters', () => {
  it('open on the watchlist for someone who watches a name, and never ask about one that is not there', () => {
    expect(asks(true)).toEqual(['What changed on my watchlist?', 'What is on the calendar this week?', 'What moved the market today?']);
    expect(asks(false)).toEqual(['What moved the market today?', 'What is on the calendar this week?', 'What is new on the radar today?']);
  });

  it('ask what moved the portfolio only of a reader with a holding, and never about the score', () => {
    for (const watches of [true, false]) expect(asks(watches).join(' ')).not.toMatch(/portfolio|scor|strong/i);
    expect(asks(true, true)).toEqual([DAY, 'What changed on my watchlist?', 'What moved the market today?']);
    expect(asks(false, true)).toEqual([DAY, 'What moved the market today?', 'What is on the calendar this week?']);
    for (const watches of [true, false]) expect(asks(watches, true).join(' ')).not.toMatch(/scor|strong/i);
  });

  it('ask what moved the portfolio in words that draw its bars under the answer', () => {
    // The lines Ask is given and the bars it draws are behind one test of the question: these words must pass it.
    expect(asksHowBookWent(DAY)).toBe(true);
  });
});

describe('the five on the Ask page', () => {
  const page = (watches: boolean, holds = false) => pageStarters({ watches, holds }).map((starter) => starter.q);

  it('open on small companies, then on what the reader follows, or on a word to learn', () => {
    expect(page(true)).toEqual(['What small companies stand out today?', 'What changed on my watchlist?', 'What is new on the radar today?', 'What moved the market today?', 'What is on the calendar this week?']);
    expect(page(false)).toEqual(['What small companies stand out today?', 'What moved the market today?', 'What is on the calendar this week?', 'What is new on the radar today?', 'What does RSI mean?']);
  });

  it('ask what moved the portfolio third, as drawn, of a reader with a holding', () => {
    expect(page(true, true)).toEqual(['What small companies stand out today?', 'What changed on my watchlist?', DAY, 'What moved the market today?', 'What is on the calendar this week?']);
    expect(page(false, true)).toEqual(['What small companies stand out today?', DAY, 'What moved the market today?', 'What is on the calendar this week?', 'What is new on the radar today?']);
  });

  it('ask only what Lyra has something to answer from', () => {
    for (const watches of [true, false]) {
      expect(lookupPlan([page(watches)[0]!], null)!.topics).toContain('standouts');
      expect(page(watches).filter((q) => asksForIdeas(q))).toEqual(['What is new on the radar today?']);
      expect(page(watches).join(' ')).not.toMatch(/portfolio|score|\bwhy\b/i);
    }
  });
});

describe('the page Ask was opened from', () => {
  const both: StarterReader = { watches: true, holds: true };
  /** And one of the holdings has a stop or target written. */
  const planned: StarterReader = { ...both, plans: true };
  const three = (at: string | null, reader = both) => startersFor(at, starterQuestions(reader), reader).map((starter) => starter.q);
  const five = (at: string | null, reader = both) => startersFor(at, pageStarters(reader), reader).map((starter) => starter.q);

  it('leads with the portfolio on Portfolio and the watchlist on Watchlist, with as many questions as before and none twice', () => {
    expect(three('/portfolio', planned)).toEqual([DAY, PLAN, 'What changed on my watchlist?']);
    expect(three('/watchlist')).toEqual([LEVEL, 'What changed on my watchlist?', DAY]);
    expect(five('/portfolio', planned)).toEqual([DAY, PLAN, 'What small companies stand out today?', 'What changed on my watchlist?', 'What moved the market today?']);
    expect(five('/watchlist')).toEqual([LEVEL, 'What changed on my watchlist?', 'What small companies stand out today?', DAY, 'What moved the market today?']);
    for (const at of ['/portfolio', '/watchlist']) expect(new Set(five(at)).size).toBe(5);
  });

  it('asks about a stop or target only of a reader who has one written: not known is not yes', () => {
    // No form in the app saves one yet, so for most readers the only true answer would be "none is saved".
    for (const reader of [both, { ...both, plans: false }, { ...both, plans: undefined }]) {
      expect(three('/portfolio', reader)).toEqual([DAY, 'What changed on my watchlist?', 'What moved the market today?']);
      expect(five('/portfolio', reader)).toEqual([DAY, 'What small companies stand out today?', 'What changed on my watchlist?', 'What moved the market today?', 'What is on the calendar this week?']);
    }
    // Nor of a reader with no holding, whatever else is said of them.
    expect(three('/portfolio', { watches: true, holds: false, plans: true })).toEqual(asks(true));
  });

  it('counts a page under one of them, and no page that only starts with the same letters', () => {
    expect(three('/portfolio/history')[0]).toBe(DAY);
    expect(three('/watchlist?open=1')[0]).toBe(LEVEL);
    expect(three('/portfolios')).toEqual(three(null));
  });

  it('changes nothing on any other page', () => {
    for (const at of [null, '/', '/updates', '/tickers/NVDA', '/economy/inflation']) {
      expect(three(at)).toEqual(starterQuestions(both).map((starter) => starter.q));
      expect(five(at)).toEqual(pageStarters(both).map((starter) => starter.q));
    }
  });

  it('never asks about a book or a list the reader does not have', () => {
    expect(three('/portfolio', { watches: true, holds: false })).toEqual(asks(true));
    expect(three('/watchlist', { watches: false, holds: true })).toEqual(asks(false, true));
    expect(five('/portfolio', { watches: false, holds: false }).join(' ')).not.toMatch(/portfolio|holding|watch/i);
  });

  it('asks nothing that Ask would take for an order, an alert to set, an idea or advice', () => {
    for (const question of [DAY, PLAN, LEVEL]) {
      expect(addRequest(question)).toBe(null);
      expect(alertRequest(question)).toBe(null);
      expect(asksForIdeas(question)).toBe(false);
      expect(asksForAdvice(question)).toBe(false);
      expect(lookupPlan([question], null)).toBe(null);
    }
    // Only the first is about the day, so only it draws the day's bars.
    expect([PLAN, LEVEL].some(asksHowBookWent)).toBe(false);
  });

  it('is about the right names when no model answers: the watchlist question the names watched, the other two the holdings', () => {
    // With the free answers spent Ask answers by code (figures-topics.ts). Null there leaves the reader's own holdings.
    expect(askedTopic(LEVEL)).toBe('watchlist');
    expect([DAY, PLAN].map(askedTopic)).toEqual([null, null]);
  });
});

describe('what is left to ask once the free answers are spent', () => {
  it('is a named stock, and the holdings only of someone who holds', () => {
    expect(figureStarters({ symbol: 'MSFT', holds: true }).map((starter) => starter.q)).toEqual(['How is MSFT doing?', 'How are my holdings doing?']);
    expect(figureStarters({ symbol: 'MSFT', holds: false }).map((starter) => starter.q)).toEqual(['How is MSFT doing?']);
    expect(figureStarters({ symbol: null, holds: false })).toEqual([]);
  });
});
