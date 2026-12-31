import { describe, expect, it } from 'vitest';
import { totalOf, winnersOf } from '@/components/gov/award-figures';
import { distinctAwards } from '@/lib/award-identity';
import type { GovAward } from '@/lib/gov-awards';

function award(path: string, amountUsd: number): GovAward {
  return {
    id: 'usa-zed-r7', region: 'US', kind: 'contract', agency: 'Example', recipient: 'Zed', tickers: ['ZED'],
    theme: 'power', date: '2026-01-01', summary: 'Synthetic', why: '', amount: '$' + amountUsd, amountUsd,
    readAt: path ? '2026-03-01' : '2026-09-30',
    source: { name: 'USAspending', domain: 'usaspending.gov', url: 'https://www.usaspending.gov/' + (path ? 'award/' + path : '') },
  };
}

describe('a late unlinked award after a short ID split', () => {
  const a = award('A', 100);
  const b = award('B', 200);
  const late = award('', 125);
  const saved = distinctAwards([a, b], { positiveOnly: true });

  it('retains both record keys and excludes an ambiguous amount on replay', () => {
    for (const input of [[...saved, late], [late, ...saved], [...saved, a, late], [a, b, late]]) {
      const rows = distinctAwards(input);
      expect(rows).toHaveLength(3);
      expect(rows.filter((row) => !row.amountIssue)).toEqual(saved);
      expect(rows.find((row) => row.amountIssue === 'unverified')?.amountUsd).toBeNull();
      expect(totalOf(rows)).toBe(300);
      expect(winnersOf(rows)[0]?.total).toBe(300);
      expect(distinctAwards(rows)).toEqual(rows);
    }
  });

  it('reserves previously issued unmatched keys even when the saved row arrives last', () => {
    const old = distinctAwards([a, b, late])[2]!;
    const rows = distinctAwards([a, b, late, old]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(4);
    expect(totalOf(rows)).toBe(300);
  });

  it('distinguishes a capped split from a genuinely unique link', () => {
    expect(totalOf([saved[0]!, late])).toBe(100);
    expect(totalOf([a, late])).toBeNull();
    expect(distinctAwards([a, late])[0]?.amountIssue).toBe('conflict');
  });
});
