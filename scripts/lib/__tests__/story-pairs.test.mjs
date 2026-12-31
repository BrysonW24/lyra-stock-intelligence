import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { judge, report, score } from '../story-pairs.mjs';

const PAIRS = JSON.parse(readFileSync(new URL('../../../tests/story-pairs.json', import.meta.url), 'utf8'));
const story = (id, publisher) => ({ title: 'A made-up headline', publisher, url: `https://${publisher.toLowerCase()}.example/articles/${id}`, publishedAt: '2026-12-08T10:00:00Z', symbols: ['MADE'] });
const pair = (id, same) => ({ id, same, kind: 'made up', a: story(1, 'North'), b: story(2, 'South') });
/** Stand-ins for the rule: one shows both, one joins and keeps the other link, one joins and loses it. */
const apart = (items) => items.map((primary) => ({ primary, headlineLinks: [] }));
const joins = ([primary, ...rest]) => [{ primary, headlineLinks: rest.map(({ url }) => ({ url })) }];
const drops = ([primary]) => [{ primary, headlineLinks: [] }];

describe('the 100 labelled pairs', () => {
  it('are 53 of one story and 47 of two, each complete and none repeated', () => {
    expect(PAIRS).toHaveLength(100);
    expect(PAIRS.filter(({ same }) => same)).toHaveLength(53);
    expect(new Set(PAIRS.map(({ id }) => id)).size).toBe(100);
    expect(new Set(PAIRS.map(({ a, b }) => JSON.stringify([a, b]))).size).toBe(100);
    for (const report of PAIRS.flatMap(({ a, b }) => [a, b])) {
      expect(report.title && report.publisher && report.symbols.length).toBeTruthy();
      expect(new URL(report.url).hostname).toMatch(/\.example$/);
      expect(Number.isFinite(Date.parse(report.publishedAt))).toBe(true);
    }
  });
});

describe('the score', () => {
  it('counts right joins against all joins and against all copies', () => {
    const results = [judge(joins, pair(1, true)), judge(apart, pair(2, true)), judge(joins, pair(3, false)), judge(apart, pair(4, false))];
    expect(score(results)).toMatchObject({ pairs: 4, same: 2, joined: 2, right: 1, precision: 0.5, recall: 0.5 });
    expect(score(results).wrong.map(({ id }) => id)).toEqual([3]);
    expect(score(results).missed.map(({ id }) => id)).toEqual([2]);
  });

  it('is nought, never perfect, for a rule that joins nothing', () => {
    expect(score([judge(apart, pair(1, true))])).toMatchObject({ precision: 0, recall: 0 });
  });

  it('faults a lost link, a pair that vanishes, a changed address and a result that depends on order', () => {
    expect(judge(joins, pair(1, true)).faults).toEqual([]);
    expect(judge(drops, pair(1, true)).faults).toEqual(["an outlet's own link is lost"]);
    expect(judge(() => [], pair(1, true)).faults).toContain('neither report is shown');
    expect(judge((items) => apart(items.map((item) => ({ ...item, url: `${item.url}?x=1` }))), pair(1, false)).faults).toContain('a row opens an address no report gave');
    expect(judge((items) => (items[0].publisher === 'North' ? joins(items) : apart(items)), pair(1, true)).faults).toContain('the order they arrive in changes what is shown');
  });

  it('says in words when a target is missed, and names the pairs', () => {
    const page = report(score([judge(joins, pair(1, true)), judge(apart, pair(2, true))]));
    expect(page).toMatch(/Precision .*\| met \|/);
    expect(page).toMatch(/Recall .*\| NOT MET \|/);
    expect(page).toContain('One story, shown twice');
    expect(page).toContain('- 2, made up:');
  });
});
