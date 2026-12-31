import { expect, it } from 'vitest';
import { distinctReports } from '../distinct-reports';

const row = (title: string, publisher: string, url: string) => ({
  title, publisher, url, publishedAt: '2026-12-29T12:00:00Z', symbols: ['SYN'],
});

it('does not choose either tied amount at one publisher permalink', () => {
  const old = row('SYN ships 80 units today', 'North', 'https://north.example/articles/11');
  const fixed = row('Correction: SYN ships 8 units today', 'North', old.url);
  const separate = row('SYN opens another site today', 'South', 'https://south.example/articles/22');
  for (const pair of [[old, fixed], [fixed, old]]) {
    const shown = distinctReports([...pair, separate], x => x);
    expect(shown).toEqual([separate]);
  }
});

it('keeps a later dated correction and a distinct publisher', () => {
  const old = row('SYN ships 80 units today', 'North', 'https://north.example/articles/11');
  const fixed = { ...row('Correction: SYN ships 8 units today', 'North', old.url), publishedAt: '2026-12-29T12:10:00Z' };
  const south = row('SYN ships 80 units today', 'South', 'https://south.example/articles/22');
  const shown = distinctReports([old, fixed, south], x => x);
  expect(shown).toContain(fixed);
  expect(shown).toContain(south);
  expect(shown).not.toContain(old);
});
