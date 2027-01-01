/** Copy into src/lib/ai/__tests__/ on an isolated pinned tree. Offline only. */
import { describe, expect, it } from 'vitest';
import { companyLines } from '@/lib/ai/company-research-live';
import { researchText, sourceText } from '@/lib/ai/company-research';

const now = Date.parse('2026-12-20T12:00:00Z');
const figures = {
  periodEnd: '2026-06-30', filed: '2026-08-20', form: '10-K',
  revenue: 240_000_000, revenueGrowth: 8, grossMargin: 34,
  operatingMargin: 12, netIncome: 18_000_000, freeCashFlow: 11_000_000,
  cash: 50_000_000, longTermDebt: 24_000_000,
};
const text = (requested: string, accountSymbol: string, filed = figures.filed) =>
  researchText([{ symbol: requested, lines: companyLines(requested, now, {
    accounts: { symbol: accountSymbol, name: 'Fictional Circuits', state: 'ok',
      readAt: '2026-12-20T10:00:00Z', figures: { ...figures, filed } },
  }) }]);

describe('fictional source boundary controls', () => {
  it('accepts matching issuer and eligible date with the exact annual amount', () => {
    expect(text('FICT', 'FICT')).toContain(
      'Annual revenue US$240,000,000 for year to 2026-06-30, filed 2026-08-20');
  });
  it('withholds mismatched issuer and future-filed annual amounts', () => {
    expect(text('FICT', 'OTHER')).not.toContain('Annual revenue');
    expect(text('FICT', 'FICT', '2026-12-21')).not.toContain('Annual revenue');
  });
  it('refuses URL-shaped untrusted citation text', () => {
    expect(sourceText('https://example.invalid/forged-filing', 60)).toBeNull();
    expect(sourceText('SEC annual accounts', 60)).toBe('SEC annual accounts');
  });
});
