/** A stored comparison is shown only when all of it is what the worker writes. Made-up filings. */
import { expect, it } from 'vitest';
import { comparisonFromRow } from '@/lib/sec/filing-comparison';
import { COMPARISON_ROW } from './comparison-row';

const withSection = (more: object) => ({ ...COMPARISON_ROW, sections: [{ ...COMPARISON_ROW.sections[0], ...more }] });

it('reads each part with its share of new and taken-out words', () => {
  const read = comparisonFromRow(COMPARISON_ROW)!;
  expect(read.parts.map(({ name, state }) => [name, state])).toEqual([
    ['What could go wrong', 'changed'], ['Legal cases', 'changed'], ['Market risks', 'same'], ['Checks on its accounts', 'unmatched'],
  ]);
  expect(read.parts[0]).toMatchObject({ id: '1A', official: 'Item 1A, risk factors', added: 0.16, removed: 0.1, total: 3 });
  expect(read.parts[0]!.changes[1]).toMatchObject({ kind: 'added', before: null, moved: 'Legal cases' });
  // The place in the document where there is one, else the document.
  expect(read.parts[0]!.after!.url).toMatch(/new\.htm#risks$/);
  expect(read.parts[0]!.before!.url).toMatch(/old\.htm$/);
  expect(read.parts[3]).toMatchObject({ missing: 'before' });
});

it.each([
  ['an address that is not SEC’s', { ...COMPARISON_ROW, url: 'https://example.com/a.htm' }],
  ['another form', { ...COMPARISON_ROW, form: '8-K' }],
  ['no parts', { ...COMPARISON_ROW, sections: [] }],
  ['a part it does not know', withSection({ item: '99' })],
  ['more new words than words', withSection({ words: { before: 100, after: 10, removed: 1, added: 11 } })],
  ['a part called the same that lists a change', { ...COMPARISON_ROW, sections: [{ ...COMPARISON_ROW.sections[2], changes_total: 1 }] }],
  ['a changed part with no changes', withSection({ changes: [] })],
  ['an added passage with an older version', withSection({ changes: [{ kind: 'added', before: [['Old', true]], after: [['New', true]] }] })],
  ['a report to set it against where it says there is none', { ...COMPARISON_ROW, state: 'no_earlier', sections: [] }],
])('shows nothing for %s', (_, row) => {
  expect(comparisonFromRow(row)).toBeNull();
});

it('says how many of these parts a corrected report holds', () => {
  const corrected = (parts: unknown[]) => comparisonFromRow({ ...COMPARISON_ROW, corrected: [{ filed: '2026-03-12', parts }] })?.corrected;
  expect(corrected([[null, '1A']])).toEqual({ filed: '2026-03-12', used: 'some' });
  expect(corrected([[null, '1A'], [null, '3'], [null, '7A'], [null, '9A']])).toEqual({ filed: '2026-03-12', used: 'all' });
  expect(corrected([])).toEqual({ filed: '2026-03-12', used: 'none' });
});
