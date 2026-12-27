import { describe, expect, it } from 'vitest';
import { groupTyped, hasStrayComma } from '../format';

/** A box with "|" where the caret is, before and after one change. */
const box = (marked: string) => {
  const [left = '', right = ''] = marked.split('|');
  return { text: left + right, caret: left.length };
};
const after = (before: string, changed: string, forward = false) => {
  const now = box(changed);
  const { text, caret } = groupTyped(before, now.text, now.caret, forward);
  return `${text.slice(0, caret)}|${text.slice(caret)}`;
};

describe('an amount as it is typed', () => {
  it('has its commas after every key', () => {
    let shown = '';
    const seen = [...'1000000'].map((key) => (shown = groupTyped(shown, shown + key, shown.length + 1).text));
    expect(seen).toEqual(['1', '10', '100', '1,000', '10,000', '100,000', '1,000,000']);
  });
  it.each([
    ['1,234', '15|,234', '15|,234'],
    ['1,234', '1,5|234', '15|,234'],
    ['1,234', '91|,234', '91|,234'],
    ['12,345', '12,3456|', '123,456|'],
    ['1,234,567', '1,|567', '1|,567'],
    ['A$250,000', 'A$1|250,000', 'A$1|,250,000'],
    ['1,234.5', '1,234.56|', '1,234.56|'],
  ])('keeps the caret by the same digit: %s, then %s', (before, changed, wanted) => {
    expect(after(before, changed)).toBe(wanted);
  });
  it('never sticks at a comma, whichever way it is deleted', () => {
    expect(after('1,234', '1|234')).toBe('1|,234');
    expect(after('1,234', '1|234', true)).toBe('1,|234');
  });
  it('keeps the noughts while the first digit is changed, and drops one that a digit follows', () => {
    expect(after('1,000', '|,000')).toBe('|000');
    expect(after('000', '2|000')).toBe('2|,000');
    expect(after('A$0', 'A$05|')).toBe('A$5|');
  });
  it('takes a paste with commas, without them, or with a currency sign', () => {
    expect(['1000000', '1,000,000', 'A$1000000', ' 2500.75 ', '0500'].map((pasted) => groupTyped('', pasted, pasted.length).text)).toEqual(['1,000,000', '1,000,000', 'A$1,000,000', ' 2,500.75 ', '500']);
  });
  it('lets a reader type their own commas', () => {
    let shown = '';
    for (const key of '1,000,000') shown = groupTyped(shown, shown + key, shown.length + 1).text;
    expect(shown).toBe('1,000,000');
  });
  it('leaves words alone, and never turns cents written with a comma into thousands', () => {
    expect(['lots', '5k', '-5', '1.2.3', '350,50'].map((typed) => groupTyped('', typed, typed.length).text)).toEqual(['lots', '5k', '-5', '1.2.3', '350,50']);
    let shown = '';
    for (const key of '350,50') shown = groupTyped(shown, shown + key, shown.length + 1).text;
    expect(shown).toBe('350,50');
    expect(['350,50', '1,00', '1,234', '1,234.50', '12'].map(hasStrayComma)).toEqual([true, true, false, false, false]);
  });
});
