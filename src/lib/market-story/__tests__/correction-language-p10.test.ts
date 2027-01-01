import { deepStrictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { groupReports } from '../distinct-reports';

function article(publisher: string, minute: number, title: string) {
  return {
    publisher, title, symbols: ['FSQ'], publishedAt: '2026-01-15T15:' + minute + ':00Z',
    url: 'https://' + publisher.toLowerCase() + '.example/articles/71?utm_source=mail#share',
  };
}

for (const word of ['decline', 'correction']) {
  it('retains the alternate link when a market ' + word + ' is the subject', () => {
    const title = 'FSQ discusses a market ' + word + ' during annual meeting';
    const a = article('One', 10, title);
    const b = article('Two', 20, title);
    const groups = groupReports([a, b], x => x, 2);
    deepStrictEqual(groups, [{
      primary: b,
      headlineLinks: [{ name: a.publisher, url: a.url, publishedAt: a.publishedAt }],
    }]);
  });
}

it('keeps labelled corrections out of alternate reading links', () => {
  const title = 'Correction: FSQ discusses a market decline during annual meeting';
  const a = article('One', 10, title);
  const b = article('Two', 20, title);
  deepStrictEqual(groupReports([a, b], x => x), [{ primary: b, headlineLinks: [] }]);
});

it('retains the newest raw version of each distinct address, whatever the input order', () => {
  const title = 'FSQ discusses a market decline during annual meeting';
  const a = article('One', 10, title);
  const b = article('Two', 20, title);
  const c = article('Three', 30, title);
  const d = article('Four', 40, title);
  const earlier = { ...a, url: a.url.split('?')[0]!, publishedAt: '2026-01-15T15:01:00Z' };
  const rows = [b, earlier, d, c, a];
  const links = [c, b, a].map(({ publisher: name, url, publishedAt }) => ({ name, url, publishedAt }));
  for (const input of [rows, [...rows].reverse()]) {
    deepStrictEqual(groupReports(input, x => x, 2), [{ primary: d, headlineLinks: links }]);
  }
});
