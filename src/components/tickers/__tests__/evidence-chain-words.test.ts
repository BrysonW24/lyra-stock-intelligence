/** What Lyra has read and Supply chains must agree: a gap in the first never says a company is on no link of the second. */
import { expect, it } from 'vitest';
import { companiesAt } from '@/components/supply-chain/chain';
import { evidenceOf } from '@/lib/research/evidence';
import { companyFactors, type StoredFactors } from '@/lib/research/factors';
import { getThemeCompanies } from '@/lib/world-radar';
import { missingWords } from '../evidence-words';

const NOW = new Date('2026-12-30T22:30:00Z');
const ON_A_LINK = [...new Set(getThemeCompanies().filter(({ nodes }) => nodes.length).map(({ symbol }) => symbol))];
/** Every read answered, and no price held, with the instrument list as it is. */
const STORED: StoredFactors = { symbols: [...ON_A_LINK, 'ZZZZ'], scores: [], company: [], funds: [], insiders: [], research: [], sessions: new Map(), news: [], industries: [], closes: [] };
const ROWS = companyFactors(STORED, NOW);
const chainOf = (symbol: string) => evidenceOf(ROWS, symbol)!.horizons['six-month'].parts.find(({ factor }) => factor === 'chain')!;

it('NVIDIA is on a link of Supply chains, and its evidence does not say otherwise', () => {
  expect(companiesAt('agi-gpu-accelerators', 'agi-infrastructure').map(({ symbol }) => symbol)).toContain('NVDA');
  expect(chainOf('NVDA').value).toBeNull();
  expect(missingWords(chainOf('NVDA'))).toBe('Not read yet: prices of linked companies');
});

it('says the same of every company on a link, and of one Lyra has placed on none', () => {
  expect(ON_A_LINK.length).toBeGreaterThan(50);
  for (const symbol of STORED.symbols) expect(missingWords(chainOf(symbol)), symbol).toBe('Not read yet: prices of linked companies');
});
