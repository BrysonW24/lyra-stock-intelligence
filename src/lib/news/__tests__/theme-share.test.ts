/**
 * P17's acceptance test for the news half: 20 made-up sessions, each labelled by hand with the shares it should give,
 * then a market holiday, an empty baseline and one dominant company. No real story is used.
 */
import { describe, expect, it } from 'vitest';
import { countSession, likeSessions, sessionClock, themeShares, themesOf, type SessionCount, type ThemeStory } from '@/lib/news/theme-share';

const CLOSE = 16 * 60;
/** 10:10am in New York in winter, 11:10am in summer: inside every session. */
const story = (day: string, words: string, place: number, symbols: string[] = []): ThemeStory => ({
  headline: `Wire report on ${words} printed as number ${place}`, source: 'Wire', url: `https://wire.example/${day}/${place}`, published_at: `${day}T15:10:00Z`, symbols,
});
const count = (day: string, words: string[], minutes = CLOSE): SessionCount =>
  countSession(words.map((each, place) => story(day, each, place)), { session: day, minutes }, true);
/** Every earlier session the same: one story on AI and one on nothing Lyra has a theme for, so AI's usual share is half. */
const usual = (day: string, minutes = CLOSE) => likeSessions(day).map((session) => count(session, ['AI', 'town elections'], minutes));
const total = (shares: { share: number }[]) => shares.reduce((sum, { share }) => sum + share, 0);

/** [what it holds, its stories, AI's share, Unclassified's share]. The shares were worked out by hand from the words. */
const SESSIONS: [string, string[], number, number][] = [
  ['AI alone', ['AI'], 100, 0],
  ['nothing with a theme', ['transport'], 0, 100],
  ['one story in two themes', ['AI robotics'], 50, 0],
  ['one story in three', ['AI quantum robotics'], 100 / 3, 0],
  ['AI and a utility', ['AI', 'electricity'], 50, 50],
  ['themes, and none of them AI', ['chips', 'quantum'], 0, 0],
  ['two on AI and one on neither', ['AI chips', 'AI', 'retail'], 50, 100 / 3],
  ['one shared and one alone', ['AI chips', 'cybersecurity'], 25, 0],
  ['three themes, one story each', ['AI', 'robotics', 'chips'], 100 / 3, 0],
  ['one story in four', ['AI robotics quantum chips'], 25, 0],
  ['one story in all five', ['AI robotics quantum chips cybersecurity'], 20, 0],
  ['chips lead', ['chips AI', 'semiconductors', 'robots'], 100 / 6, 0],
  ['one of four', ['AI', 'banks', 'airlines', 'retail'], 25, 75],
  ['only unclassified', ['trade', 'farming', 'water'], 0, 100],
  ['AI in both, shared both times', ['AI robots', 'AI quantum'], 50, 0],
  ['one in three themes and one alone', ['AI chips quantum', 'AI'], 200 / 3, 0],
  ['two of three', ['AI', 'artificial intelligence', 'drought'], 200 / 3, 100 / 3],
  ['mostly unclassified', ['AI robotics', 'freight', 'shipping', 'aviation'], 12.5, 75],
  ['a bit of each', ['AI chips', 'banking', 'chips AI', 'robotics'], 25, 25],
  ['four on AI', ['AI', 'AI', 'AI', 'AI'], 100, 0],
];
/** Each session's shares for chips, robotics, quantum and cybersecurity, worked out by hand by a lane that did not build this. */
const OTHER_SHARES: number[][] = [
  [0, 0, 0, 0], [0, 0, 0, 0], [0, 50, 0, 0], [0, 100 / 3, 100 / 3, 0], [0, 0, 0, 0],
  [50, 0, 50, 0], [100 / 6, 0, 0, 0], [25, 0, 0, 50], [100 / 3, 100 / 3, 0, 0], [25, 25, 25, 0],
  [20, 20, 20, 20], [50, 100 / 3, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 25, 25, 0],
  [100 / 6, 0, 100 / 6, 0], [0, 0, 0, 0], [0, 12.5, 0, 0], [25, 25, 0, 0], [0, 0, 0, 0],
];
const DAYS = likeSessions('2026-12-31');

describe('20 labelled sessions', () => {
  it('are 20 full trading days', () => {
    expect(SESSIONS).toHaveLength(20);
    expect(DAYS).toHaveLength(20);
    // Christmas Eve closes early and Christmas is shut, so neither is one of them.
    for (const day of ['2026-12-24', '2026-12-25']) expect(DAYS).not.toContain(day);
    // The sessions before the earliest of them step over Thanksgiving and the short day after it.
    const before = likeSessions(DAYS.at(-1)!);
    expect(before).toHaveLength(20);
    for (const day of ['2026-11-26', '2026-11-27']) expect(before).not.toContain(day);
  });

  it('give the other four themes their labelled shares too', () => {
    SESSIONS.forEach(([name, words], place) => {
      const { shares } = themeShares(count(DAYS[place]!, words), usual(DAYS[place]!));
      ['chips', 'robotics', 'quantum', 'cybersecurity'].forEach((theme, at) =>
        expect(shares.find((row) => row.theme === theme)?.share ?? 0, `${name}, ${theme}`).toBeCloseTo(OTHER_SHARES[place]![at]!, 10));
    });
  });

  it('compares with the average of all 20 earlier sessions, not the newest or the middle one', () => {
    const day = '2026-12-31';
    // The newest five are all on AI and the other fifteen on nothing with a theme: AI averages 5 in 20.
    const earlier = likeSessions(day).map((session, place) => count(session, [place < 5 ? 'AI' : 'town elections']));
    const { shares } = themeShares(count(day, ['AI', 'town elections']), earlier);
    expect(shares.find((row) => row.theme === 'ai')).toMatchObject({ share: 50, usual: 25, change: 25 });
    expect(shares.find((row) => row.theme === 'unclassified')).toMatchObject({ share: 50, usual: 75, change: -25 });
  });

  it.each(SESSIONS.map((row, place) => [...row, DAYS[place]!] as const))('%s', (_, words, ai, unclassified, day) => {
    const { shares, compared, withheld } = themeShares(count(day, words), usual(day));
    const share = (theme: string) => shares.find((row) => row.theme === theme);
    expect(withheld).toBeNull();
    expect(compared).toBe(20);
    expect(total(shares)).toBeCloseTo(100, 9);
    expect(share('ai')!.share).toBeCloseTo(ai, 9);
    expect(share('ai')!.change).toBeCloseTo(ai - 50, 9);
    expect(share('unclassified')!.share).toBeCloseTo(unclassified, 9);
    // What one theme gains the others lose.
    expect(shares.reduce((sum, { change }) => sum + change!, 0)).toBeCloseTo(0, 9);
  });
});

describe('the clock', () => {
  it('keeps the last session on a market holiday and a weekend, and stops at an early close', () => {
    // Christmas Day at 1pm in New York: Christmas Eve closed at 1pm.
    expect(sessionClock(new Date('2026-12-25T18:00:00Z'))).toEqual({ session: '2026-12-24', minutes: 780 });
    expect(sessionClock(new Date('2026-11-26T18:00:00Z'))).toEqual({ session: '2026-11-25', minutes: 960 });
    expect(sessionClock(new Date('2026-12-20T18:00:00Z'))).toEqual({ session: '2026-12-18', minutes: 960 });
    expect(sessionClock(new Date('2026-12-23T16:30:00Z'))).toEqual({ session: '2026-12-23', minutes: 690 });
    expect(sessionClock(new Date('2026-12-23T23:30:00Z'))).toEqual({ session: '2026-12-23', minutes: 960 });
    // Past the days the calendar knows, a holiday could not be told from a session.
    expect(sessionClock(new Date('2046-01-02T18:00:00Z'))).toBeNull();
  });

  it('counts only this session\'s stories, up to its time of day', () => {
    const late = { ...story('2026-12-23', 'AI', 1), published_at: '2026-12-23T21:30:00Z' };
    const holiday = story('2026-12-25', 'AI', 2);
    const read = countSession([story('2026-12-23', 'chips', 0), late, holiday], { session: '2026-12-23', minutes: CLOSE }, true);
    expect(read).toMatchObject({ stories: 1, complete: true });
    expect(Object.keys(read.themes)).toEqual(['chips']);
  });

  it('compares sessions counted to the same time of day only', () => {
    const today = count('2026-12-23', ['AI'], 690);
    expect(themeShares(today, usual('2026-12-23', 690)).withheld).toBeNull();
    expect(themeShares(today, usual('2026-12-23', CLOSE))).toMatchObject({ compared: 0, withheld: 'too-few-sessions' });
  });
});

describe('a change is withheld, and the shares kept, when it cannot be worked out', () => {
  const day = '2026-12-23';
  const today = count(day, ['AI', 'retail']);
  const held = (now: SessionCount, before: SessionCount[]) => {
    const read = themeShares(now, before);
    expect(read.shares.every(({ usual: was, change }) => was === null && change === null)).toBe(true);
    return read;
  };

  it('with an empty baseline', () => {
    const read = held(today, []);
    expect(read).toMatchObject({ compared: 0, withheld: 'too-few-sessions' });
    expect(total(read.shares)).toBeCloseTo(100, 9);
  });

  it('with one session missing, empty or cut short', () => {
    const before = usual(day);
    expect(held(today, before.slice(1))).toMatchObject({ compared: 19, withheld: 'too-few-sessions' });
    expect(held(today, [count(before[0]!.session, []), ...before.slice(1)]).withheld).toBe('too-few-sessions');
    expect(held(today, [{ ...before[0]!, complete: false }, ...before.slice(1)]).withheld).toBe('too-few-sessions');
  });

  it('when today\'s read was cut short, has a story with no time, or has none at all', () => {
    const clock = { session: day, minutes: CLOSE };
    expect(held(countSession([story(day, 'AI', 0)], clock, false), usual(day)).withheld).toBe('read-cut-short');
    expect(held(countSession([story(day, 'AI', 0), { ...story(day, 'AI', 1), published_at: '' }], clock, true), usual(day)).withheld).toBe('read-cut-short');
    expect(held(count(day, []), usual(day))).toMatchObject({ shares: [], withheld: 'no-stories' });
  });
});

describe('what a story counts for', () => {
  const clock = { session: '2026-12-23', minutes: CLOSE };

  it('is one story however many outlets ran it and companies it was fetched for', () => {
    const first = story(clock.session, 'AI', 0, ['NVDA']);
    const reprint = { ...first, source: 'Daily', url: 'https://daily.example/reprint' };
    const again = { ...first, symbols: ['AMD'] };
    expect(countSession([first, reprint], clock, true).stories).toBe(1);
    expect(countSession([first, again], clock, true).stories).toBe(1);
  });

  it('is one story when each outlet\'s copy was fetched for a different company, or its address has a query, and keeps both companies', () => {
    const wire = story(clock.session, 'chips', 0, ['NVDA']);
    const daily = { ...wire, source: 'Daily', url: 'https://daily.example/read?id=9', symbols: ['AMD'] };
    const both = countSession([wire, daily, story(clock.session, 'chips', 1, ['NVDA'])], clock, true);
    expect(both.stories).toBe(2);
    // Daily's copy is the one counted, so NVIDIA is on both stories only if it came across from Wire's.
    expect(both.themes.chips).toEqual({ weight: 2, stories: 2, mostlyOne: { symbol: 'NVDA', stories: 2 } });
    // Over six hours apart it is told again, so it counts again.
    expect(countSession([{ ...wire, published_at: `${clock.session}T14:30:00Z` }, { ...daily, published_at: `${clock.session}T20:59:00Z` }], clock, true).stories).toBe(2);
  });

  it('does not take a blue chip for a computer chip', () => {
    for (const words of ['Blue chip stocks slip', 'Blue-chip shares slip']) expect(themesOf({ headline: words, symbols: [] })).toEqual(['unclassified']);
    expect(themesOf({ headline: 'Chip stocks slip', symbols: [] })).toEqual(['chips']);
  });

  it('does not take chips to eat or bet with, or a phrase, for computer chips', () => {
    for (const words of ['Snack maker lifts potato chip prices', 'Tortilla-chips recall widens', 'Tariffs are a bargaining chip', 'Rivals chip away at its lead', 'Lenders chip in US$5 million'])
      expect(themesOf({ headline: words, symbols: [] }), words).toEqual(['unclassified']);
    for (const words of ['New chips in 2027 phones', 'Puts its own chip in cars', 'Chips Act money lands', 'Memory-chip prices rise', 'Blue chips slip as chipmakers rally', 'Microsoft to buy AI chips in $5 billion deal', 'Apple orders chips in US$2 billion agreement'])
      expect(themesOf({ headline: words, symbols: [] }), words).toContain('chips');
  });

  it('goes by the headline\'s words, then by the companies it names, then to Unclassified', () => {
    expect(themesOf({ headline: 'Maker opens a quantum lab', symbols: ['NVDA'] })).toEqual(['quantum']);
    expect(themesOf({ headline: 'Maker opens an office', symbols: ['CRWD'] })).toEqual(['cybersecurity']);
    expect(themesOf({ headline: 'Maker opens an office', symbols: ['GOOG'] })).toEqual(['ai']);
    expect(themesOf({ headline: 'Maker said it opens an office', symbols: ['KO'] })).toEqual(['unclassified']);
  });

  it('says when a theme\'s share is mostly one company', () => {
    const stories = [0, 1, 2].map((place) => story(clock.session, 'chips', place, ['MU'])).concat(story(clock.session, 'chips', 3, ['AMD', 'INTC']));
    const today = countSession(stories, clock, true);
    expect(today.themes.chips).toEqual({ weight: 4, stories: 4, mostlyOne: { symbol: 'MU', stories: 3 } });
    expect(themeShares(today, usual(clock.session)).shares[0]).toMatchObject({ theme: 'chips', share: 100, mostlyOne: { symbol: 'MU', stories: 3 } });
    const spread = ['MU', 'AMD', 'INTC', 'TXN'].map((symbol, place) => story(clock.session, 'chips', place, [symbol]));
    expect(countSession(spread, clock, true).themes.chips!.mostlyOne).toBeNull();
  });

  it('keeps a theme with no story today, to say it fell', () => {
    const { shares } = themeShares(count(clock.session, ['chips']), usual(clock.session));
    expect(shares.find(({ theme }) => theme === 'ai')).toMatchObject({ share: 0, usual: 50, change: -50, stories: 0 });
  });
});
