/** A stored P/E of nought or below is a loss or a gap: Data says so, as the company's own page does. */
import { describe, expect, it } from 'vitest';
import { storedFacts, storedItems } from '../stored-items';
import { STORED_TABLES } from '@/lib/stored-tables';

const spec = STORED_TABLES.find(({ table }) => table === 'valuation_metrics')!;

function item(pe_ratio: number | string | null) {
  const rows = [{ symbol: 'NVDA', pe_ratio, valuation_flag: 'fair', rule_of_40: null, computed_at: '2026-12-11T01:00:00Z' }];
  const [only] = storedItems({ spec, rows, readAt: null, unavailable: false }, 'UTC', {}, {});
  const facts = storedFacts(only!, 'UTC', {});
  return { second: only!.second, bar: only!.bar, fact: (name: string) => facts.find((entry) => entry.name === name)?.second };
}

describe('a stored P/E', () => {
  it('is not a figure when there was no profit', () => {
    for (const pe of [0, -8.25, '-8.25']) {
      expect(item(pe).second).toBe('P/E not meaningful · fair');
      expect(item(pe).fact('P/E')).toBe('Not meaningful');
      expect(item(pe).bar).toBeNull();
    }
  });

  it('is shown when there was, and a missing one is said to be missing', () => {
    expect(item(30.123).second).toBe('P/E 30.12 · fair');
    expect(item(null).second).toBe('No P/E stored · fair');
    expect(item(null).fact('P/E')).toBe('-');
  });

  it('leaves a Rule of 40 nobody could work out blank', () => {
    expect(item(30).fact('Rule of 40')).toBe('-');
  });
});
