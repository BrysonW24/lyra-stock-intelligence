import { expect, it } from 'vitest';
import { groupReports } from '../distinct-reports';

const row = (publisher: string, path: string, title = 'SYN opens a new plant today') => ({
  title, publisher, url: `https://${publisher.toLowerCase()}.example/articles/${path}`,
  publishedAt: '2026-12-29T12:00:00Z', symbols: ['SYN'],
});

it('keeps every distinct source address for one displayed headline', () => {
  const input = [row('A', '101'), row('B', '202'), row('C', '303'), row('D', '404')];
  const [group] = groupReports(input, x => x, 2);
  expect(groupReports(input, x => x, 2)).toHaveLength(1);
  expect(new Set([group.primary.url, ...group.headlineLinks.map(x => x.url)])).toEqual(
    new Set(input.map(x => x.url)));
  expect(group.headlineLinks.map(x => x.name)).toEqual(['B', 'C', 'D']);
});

it('does not turn a separately addressed correction into corroboration', () => {
  const original = row('A', '101');
  const correction = row('A', '999', 'Correction: SYN closes a plant today');
  const groups = groupReports([original, correction], x => x);
  expect(groups).toHaveLength(2);
  expect(groups.every(x => x.headlineLinks.length === 0)).toBe(true);
});
