import { describe, expect, it } from 'vitest';
import { isTradingDayOn } from '@/lib/market-calendar';
import { dotStories } from '../dot-story';
import { doingViews, type Closes } from '../how-it-is-doing';
import { numberDots } from '../numbered-dots';
import { whatIsNew, type NewItem, type NewReason } from '../what-is-new';

/** Every day New York traded to 30 Dec 2026, one point up a day from 100. The company is made up. */
const all: string[] = [];
for (let at = Date.parse('2025-06-02T00:00:00Z'); at <= Date.parse('2026-12-30T00:00:00Z'); at += 86_400_000) {
  const day = new Date(at).toISOString().slice(0, 10);
  if (isTradingDayOn(day, 'US')) all.push(day);
}
const closesOf = (dates: string[], lastDayFinished = true): Closes => ({ dates, closes: dates.map((day) => 100 + all.indexOf(day)), lastDayFinished });
const CLOSES = closesOf(all);
const price = (day: string) => (100 + all.indexOf(day)).toFixed(2);

const results = (at: string): NewItem => ({ id: 'results', kind: 'results', title: 'Sales up 22% on a year earlier', meta: 'Results', value: 'US$412m', href: 'https://www.sec.gov/report', dotHref: 'https://www.sec.gov/notice', day: at.slice(0, 10), dated: { kind: 'published', at } });
const award = (date: string): NewReason => ({ kind: 'gov_award', symbol: 'NWR', agency: 'US Navy', date, amountUsd: 48_000_000, sourceUrl: 'https://www.usaspending.gov/a', readAt: '2026-12-30T02:00:00Z' });
const buy = (date: string): NewReason => ({ kind: 'insider_buy', symbol: 'NWR', role: 'officer', date, dateIs: 'traded', valueUsd: 1_000_000, shares: 5400, sourceUrl: 'https://www.sec.gov/f4', readAt: '2026-12-30T02:00:00Z' });

const stories = (items: NewItem[], own = CLOSES, currency: string | null = 'USD', symbol = 'NWR') => dotStories(items, numberDots(items, doingViews(symbol, own, '', null).at(-1), own, symbol), own, symbol, currency);
const one = (items: NewItem[], own?: Closes) => stories(items, own)[1]!;

describe('what opens behind a dot', () => {
  it('results after the close: when they came out, why the dot is a day later, and two closes each side', () => {
    const story = one([results('2026-12-10T21:20:00Z')]);
    expect(story.when).toBe('Announced Thu 10 Dec, 4:20pm New York · US$412m');
    expect(story.why).toBe('After the close, so it sits on Friday.');
    expect(story.days.map(({ name, note, close, marked }) => [name, note ?? '', close, marked])).toEqual([
      ['Wed 9 Dec', '', price('2026-12-09'), false],
      ['Thu 10 Dec', 'Announced after this close', price('2026-12-10'), false],
      ['Fri 11 Dec', '', price('2026-12-11'), true],
      ['Mon 14 Dec', '', price('2026-12-14'), false],
      ['Tue 15 Dec', '', price('2026-12-15'), false],
    ]);
    expect(story.unit).toBe('US$');
    expect(story.foot).toEqual(['Lyra does not say why a price moved.']);
    expect(story.source).toEqual({ label: 'Open the filing at SEC', href: 'https://www.sec.gov/notice' });
  });

  it('opens on the results when a newer purchase shares their dot', () => {
    const story = one([...whatIsNew([buy('2026-12-17')]), results('2026-12-10T21:20:00Z')]);
    expect(story.title).toBe('Sales up 22% on a year earlier');
    expect(story.when).toBe('Announced Thu 10 Dec, 4:20pm New York · US$412m');
    expect(story.days.find(({ marked }) => marked)?.day).toBe('2026-12-11');
    expect(story.others.map(({ title }) => title)).toEqual(['An officer bought shares']);
  });

  it('before the close it sits on its own day and gives no reason', () => {
    const story = one([results('2026-12-10T12:05:00Z')]);
    expect(story.why).toBeUndefined();
    expect(story.when).toContain('7:05am New York');
    expect(story.days.find(({ marked }) => marked)).toMatchObject({ day: '2026-12-10', note: 'Announced before this close' });
  });

  it('on a day the market was shut it says so, and never that it was after a close', () => {
    // A Saturday, and Thanksgiving.
    expect(one([results('2026-12-12T15:00:00Z')]).why).toBe('The market was shut that day, so it sits on Monday.');
    expect(one([results('2026-11-26T15:00:00Z')]).why).toBe('The market was shut that day, so it sits on Friday.');
  });

  it('gives each move from the close before it, from outside the table for its first day', () => {
    const [first] = one([results('2026-12-10T21:20:00Z')]).days;
    const [now, before] = [Number(price('2026-12-09')), Number(price('2026-12-08'))];
    expect(first!.move).toEqual({ text: `+${((now / before - 1) * 100).toFixed(1)}%`, tone: 'up' });
  });

  it('keeps a missing day as no close, and gives no move across it', () => {
    const story = one(whatIsNew([award('2026-10-26')]), closesOf(all.filter((day) => day !== '2026-10-27')));
    expect(story.days.map(({ name, close, move }) => [name, close === null, move === null])).toEqual([
      ['Thu 22 Oct', false, false], ['Fri 23 Oct', false, false], ['Mon 26 Oct', false, false], ['Tue 27 Oct', true, true], ['Wed 28 Oct', false, true],
    ]);
    expect(story.foot).toEqual(['One close is missing at the source.', 'Lyra does not fill it in.']);
    expect(story.when).toBe('Signed Mon 26 Oct · US$48m reported, read 30 Dec');
    expect(story.source.label).toBe('Open the award record');
  });

  it('calls no close missing where Lyra has no trading calendar', () => {
    const own = closesOf(all.filter((day) => day !== '2026-10-27'));
    const story = stories(whatIsNew([award('2026-10-26')]), own, null, 'NWR.L')[1]!;
    expect(story.days.map(({ day }) => day)).toEqual(['2026-10-22', '2026-10-23', '2026-10-26', '2026-10-28', '2026-10-29']);
    expect(story.unit).toBe('Close');
    expect(story.foot).toEqual(['Lyra does not say why a price moved.']);
  });

  it('says when there are fewer than two closes since, and leaves out a day still trading', () => {
    expect(one(whatIsNew([buy('2026-12-29')])).foot).toEqual(['Only one close since.']);
    expect(one(whatIsNew([buy('2026-12-30')])).foot).toEqual(['No close since.']);
    const open = one(whatIsNew([buy('2026-12-29')]), closesOf(all, false));
    expect(open.foot).toEqual(['No close since.']);
    expect(open.days.at(-1)!.day).toBe('2026-12-29');
  });

  it('lists what shares the dot, each with its own day and link', () => {
    const story = one(whatIsNew([buy('2026-12-22')], results('2026-12-10T21:20:00Z')));
    // Results open first, whichever is newer: the dot is on their day.
    expect(story.title).toBe('Sales up 22% on a year earlier');
    expect(story.when).toBe('Announced Thu 10 Dec, 4:20pm New York · US$412m');
    expect(story.others).toEqual([{ id: expect.any(String), title: 'An officer bought shares', when: 'Bought Tue 22 Dec · US$1.0m', href: 'https://www.sec.gov/f4' }]);
  });

  it('has a story for every dot and none without one, and never gives a cause', () => {
    const made = stories(whatIsNew([buy('2026-04-14'), award('2026-08-13')], results('2026-12-10T21:20:00Z')));
    expect(Object.keys(made)).toEqual(['1', '2', '3']);
    expect(JSON.stringify(made)).not.toMatch(/because|due to|led to|sent the/i);
    expect(stories([])).toEqual({});
  });
});
