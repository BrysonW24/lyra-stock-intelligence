import { describe, expect, it } from 'vitest';
import { distinctAwards } from '@/lib/award-identity';
import { totalOf, winnersOf } from '@/components/gov/award-figures';
import { normaliseAward } from '@/lib/ingestion/usaspending';

const original = {
  'Recipient Name': 'Glint USA LLC', 'Recipient UEI': 'TEST00000001', 'Awarding Agency': 'Example Agency',
  'Award ID': 'FA-01', 'Award Amount': 100, generated_internal_id: 'CONT_AWD_1',
};
const parent = { symbol: 'PAR', recipient: 'Glint Holdings', theme: 'power' };
const child = { symbol: 'SUB', recipient: 'Glint USA', theme: 'power' };
const first = normaliseAward(original, parent);

describe('the same federal contract in two recipient searches', () => {
  it('withholds an unordered amendment even if one link is missing', () => {
    const changed = normaliseAward({ ...original, generated_internal_id: undefined, 'Award Amount': 125 }, child);
    expect(totalOf([first])).toBe(100);
    expect(totalOf([changed])).toBe(125);
    for (const rows of [[first, changed], [changed, first]]) {
      const merged = distinctAwards(rows);
      expect(merged).toHaveLength(1);
      expect(merged[0]?.source.url).toBe(first.source.url);
      expect(merged[0]?.amountIssue).toBe('conflict');
      expect(totalOf(merged)).toBeNull();
      expect(winnersOf(merged)).toEqual([]);
    }
  });

  it('counts a shared amount once without choosing a winner by order', () => {
    const other = normaliseAward(original, child);
    for (const rows of [[first, other], [other, first, other]]) {
      expect(totalOf(rows)).toBe(100);
      expect(winnersOf(rows)).toEqual([]);
      expect(distinctAwards(rows)[0]?.id).toBe(first.id);
    }
  });

  it('keeps different record links and different recipients separate', () => {
    const other = normaliseAward({ ...original, generated_internal_id: 'CONT_AWD_2' }, child);
    const unrelated = normaliseAward({ ...original, generated_internal_id: undefined, 'Recipient UEI': 'TEST00000002' }, child);
    expect(totalOf([first, unrelated])).toBe(200);
    const both = distinctAwards([first, other]);
    expect(totalOf(both)).toBe(200);
    expect(distinctAwards(both)).toEqual(both);
  });
});

it('counts a shared record once without assigning a winner across recipient IDs or saved ticker lists', () => {
  const second = normaliseAward({ ...original, 'Recipient UEI': 'TEST00000002' }, parent);
  for (const rows of [[first, second], [second, first], [{ ...first, tickers: ['PAR', 'SUB'] }]]) {
    expect(totalOf(rows)).toBe(100);
    expect(winnersOf(rows)).toEqual([]);
    expect(distinctAwards(rows)[0]?.tickers).toEqual([]);
  }
});
