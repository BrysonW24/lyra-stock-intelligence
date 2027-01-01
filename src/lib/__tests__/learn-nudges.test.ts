/** Which lesson goes with what a screen shows, by code (learn-nudges-v3.html). Nothing fits, nothing shows. */
import { describe, expect, it } from 'vitest';
import { lessonAt, lessonFor, readingNudge } from '@/lib/learn-nudges';
import { todaysLesson, type LearnProgress } from '@/lib/learn-progress';
import { getLesson, TRACKS } from '@/lib/lessons';
import { watchReasons } from '@/lib/watch-reasons';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow } from '@/types/scanner';

const RSI = { title: 'RSI in plain words', href: '/education/lesson/lyra-itself/rsi-in-plain-words' };

describe('the lesson under an answer', () => {
  it('is the one the question names', () => {
    expect(lessonFor('What does the RSI say?', '')).toMatchObject(RSI);
  });

  it('is else the first reading the answer gives', () => {
    expect(lessonFor('Tell me about NVDA.', 'Its RSI is 44, inside the band.')).toMatchObject(RSI);
  });

  it('is none for an answer that names no reading', () => {
    expect(lessonFor('Tell me about NVDA.', 'The company sells chips. Its price fell.')).toBeNull();
    expect(lessonFor('', '')).toBeNull();
  });
});

describe('the lesson an address stands for', () => {
  it('is the lesson itself, or the one written on that topic', () => {
    expect(lessonAt(RSI.href)).toMatchObject(RSI);
    expect(lessonAt('/education/topics/rsi')).toMatchObject(RSI);
  });

  it('is none for a topic no lesson is written on', () => {
    expect(lessonAt('/education/topics/distance-from-low')).toBeNull();
    expect(lessonAt('/education/topics/no-such-topic')).toBeNull();
  });
});

describe("the row under a stock's reasons", () => {
  /** A strong setup with one true reason, given in the words the scan itself writes. */
  const reasons = (over: Partial<SignalRow>) => watchReasons({
    ...demoDashboardData.signals[0]!, symbol: 'NWR', status: 'strong_setup', score: 82, sample: undefined, scoredOn: 'daily', scoredDay: '2026-12-23',
    priceDay: '2026-12-23', priceFinal: true, priceChange1d: Number.NaN, volumeRatio: 1, distanceFromLow: 30, priceVsSma50: -4, ...over,
  } as SignalRow);

  it.each([
    ['volume', { volumeRatio: 2.4 }, 'Volume', /^\/education\/lesson\//, /^A \d-minute lesson on the reading above$/],
    ['the 50-day average', { priceVsSma50: 4 }, 'Moving averages', /^\/education\/lesson\//, /^A \d-minute lesson on the reading above$/],
    ['the 60-day low, which has no lesson, so its topic page', { distanceFromLow: 4.2 }, 'Distance from Low', /^\/education\/topics\/distance-from-low$/, /^A page in Learn on the reading above$/],
  ])('%s', (_what, over, name, href, second) => {
    const given = reasons(over);
    expect(given).toHaveLength(1);
    const row = readingNudge(given)!;
    expect(row.name).toBe(name);
    expect(row.href).toMatch(href);
    expect(row.second).toMatch(second);
  });

  it('is about the first of them, the one always on the card', () => {
    const all = reasons({ volumeRatio: 2.4, distanceFromLow: 4.2, priceVsSma50: 4 });
    expect(all.length).toBeGreaterThan(1);
    expect(readingNudge(all)).toEqual(readingNudge(all.slice(0, 1)));
  });

  it('is none with no reason, or with one no page explains', () => {
    expect(readingNudge([])).toBeNull();
    expect(readingNudge([{ short: 'New', long: 'A contract from the Department of Defense' }])).toBeNull();
  });
});

describe('the lesson of the day', () => {
  const NOON = new Date(2026, 11, 24, 12);
  const progress = (done: Record<string, string>): LearnProgress => ({ v: 1, done });

  it('is the first one for a reader who has finished none', () => {
    const today = todaysLesson(progress({}), NOON)!;
    expect(today).toMatchObject({ n: 1, done: 0, of: TRACKS[0]!.lessons.length, first: true });
    expect(today.lesson).toBe(getLesson(TRACKS[0]!.id, 1));
  });

  it('goes on with the track last read, counted in that track', () => {
    const today = todaysLesson(progress({ fear: '2026-12-18' }), NOON)!;
    expect([today.track.id, today.n, today.done, today.first]).toEqual(['managing-emotions', 2, 1, false]);
    expect(today.of).toBe(today.track.lessons.length);
  });

  it('is over once any lesson is finished today, and back the next day', () => {
    expect(todaysLesson(progress({ fear: '2026-12-24' }), NOON)).toBeNull();
    expect(todaysLesson(progress({ fear: '2026-12-24' }), new Date(2026, 11, 25, 0, 5))?.lesson.id).toBe('greed');
  });

  it('is none when every lesson is finished', () => {
    const all = Object.fromEntries(TRACKS.flatMap((track) => track.lessons.map((lesson) => [lesson.id, '2026-12-18'])));
    expect(todaysLesson(progress(all), NOON)).toBeNull();
  });
});
