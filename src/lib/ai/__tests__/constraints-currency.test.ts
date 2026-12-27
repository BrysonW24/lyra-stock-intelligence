import { describe, expect, it } from 'vitest';
import { buildConstraintsBlock } from '@/lib/ai/user-context';

const money = { cashAvailable: 12000, maxPositionSizePct: 10, defaultTradeAmount: 500, monthlyContribution: 250, goalTargetAmount: 50000 };

describe('the profile block carries the reader\'s own currency', () => {
  it('prints every amount in their currency', () => {
    const block = buildConstraintsBlock({ ...money, baseCurrency: 'aud' });
    for (const amount of ['A$12,000.00', 'A$500.00', 'A$250.00', 'A$50,000.00', 'A$38,000.00']) {
      expect(block).toContain(amount);
    }
    // No bare dollar sign is left, which a reader of Australian dollars would take for US ones.
    expect(block).not.toMatch(/(?<!A)\$\d/);
  });

  it('gives the most in one share as a share of what they hold, as Portfolio flags it, and never as an amount of cash', () => {
    const line = (given: Parameters<typeof buildConstraintsBlock>[0]) => buildConstraintsBlock(given).split('\n').find((each) => each.startsWith('- Max position size'));
    const said = line({ ...money, baseCurrency: 'AUD' })!;
    expect(said).toContain('10% of the value of all their holdings, with cash not counted');
    // 10% of their A$12,000 cash was once given as the most they could hold of one share.
    expect(said).not.toMatch(/A\$|1,200/);
    // The same words with no cash saved: the limit does not lean on it.
    expect(line({ ...money, cashAvailable: null, baseCurrency: 'AUD' })).toBe(said);
  });

  it('says the currency is not set, never US dollars, when none is saved or it is not a code', () => {
    for (const baseCurrency of [null, 'dollars']) {
      const block = buildConstraintsBlock({ ...money, baseCurrency });
      expect(block).toContain('12,000 (currency not set)');
      expect(block).not.toContain('$12,000');
    }
  });
});
