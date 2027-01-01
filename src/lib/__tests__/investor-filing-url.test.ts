import { describe, expect, it } from 'vitest';
import { edgarFilingUrl, investorFromFiling, mergeFilings } from '@/lib/investor-filings';
import { getInvestors, storedFundMoves } from '@/lib/world-radar';

describe('the filing link', () => {
  it('builds the EDGAR index page from the CIK and accession number', () => {
    expect(edgarFilingUrl('0001067983', '0000950123-25-011557')).toBe(
      'https://www.sec.gov/Archives/edgar/data/1067983/000095012325011557/0000950123-25-011557-index.htm',
    );
  });

  it('gives no link, never a wrong one, for a missing or malformed value', () => {
    expect(edgarFilingUrl(null, '0000950123-25-011557')).toBeNull();
    expect(edgarFilingUrl('1067983', null)).toBeNull();
    expect(edgarFilingUrl('1067983', '950123-25-11557')).toBeNull();
    expect(edgarFilingUrl('../x', '0000950123-25-011557')).toBeNull();
  });

  it.each(['increase', 'reduce'])('reports the position without an unverified %s', (action) => {
    const roster = getInvestors()[0];
    const held = { cusip: '000000001', name: 'Test Co', symbol: 'TEST', weight_pct: 8, action, shares: 150, prev_shares: 100 };
    const position = (verified: boolean) => investorFromFiling(roster, {
      manager_id: roster.id, period_end: '2026-09-30', filing_date: '2026-11-14', form: '13F-HR', cik: '1067983',
      accession: '0000950123-26-011557', positions: [{ ...held, comparison_verified: verified }], options: [],
    }).moves[0];
    expect(position(false)).toMatchObject({ action: 'listed', shares: 150 });
    expect(position(false)).not.toHaveProperty('changePct');
    expect(position(false)).not.toHaveProperty('sharesBefore');
    expect(position(true)).toMatchObject({ action, sharesBefore: 100 });
  });

  it('puts the link on the manager read from a filing', () => {
    const roster = getInvestors()[0];
    const row = { manager_id: roster.id, period_end: '2026-09-30', filing_date: '2026-11-14', form: '13F-HR', cik: '1067983', accession: '0000950123-26-011557', positions: [], options: [] };
    expect(investorFromFiling(roster, row).filingUrl).toContain('/1067983/000095012326011557/');
    expect(investorFromFiling(roster, { ...row, accession: null }).filingUrl).toBeUndefined();
  });

  it('names later filings that only add holdings, and drops one it could not link to', () => {
    const roster = getInvestors()[0];
    const position = { cusip: '000000001', symbol: 'TEST', name: 'Test Co', weight_pct: 100, action: 'hold' };
    const row = (added_later?: { accession: string; filing_date: string }[]) => ({
      manager_id: roster.id, period_end: '2026-09-30', filing_date: '2026-11-14', form: '13F-HR', cik: '1067983', accession: '0000950123-26-011557',
      positions: [{ ...position, ...(added_later ? { added_later } : {}) }], options: [],
    });
    const read = investorFromFiling(roster, row([{ accession: '0000950123-26-011999', filing_date: '2026-11-20' }, { accession: 'bad', filing_date: '2026-11-19' }]));
    expect(read.addedLater).toEqual([{ filingDate: '2026-11-20', url: 'https://www.sec.gov/Archives/edgar/data/1067983/000095012326011999/0000950123-26-011999-index.htm' }]);
    expect(read.moves).toHaveLength(1);
    expect(investorFromFiling(roster, row())).not.toHaveProperty('addedLater');
  });

  it('dates a holding a later filing added by that filing, and the others by the first', () => {
    const roster = getInvestors()[0];
    const position = { cusip: '000000001', symbol: 'TEST', name: 'Test Co', weight_pct: 50, action: 'unknown' };
    const read = investorFromFiling(roster, {
      manager_id: roster.id, period_end: '2026-09-30', filing_date: '2026-11-14', form: '13F-HR', cik: '1067983', accession: '0000950123-26-011557',
      positions: [{ ...position, added_later: [{ accession: '0000950123-26-011999', filing_date: '2026-11-20', counted: true }] }, { ...position, symbol: 'LATE', filed_later: '2026-11-20', filed_later_accession: '0000950123-26-011999' }], options: [],
    });
    expect(read.addedLater?.[0]?.counted).toBe(true);
    expect(read.moves[1]?.filedLater?.url).toBe(read.addedLater?.[0]?.url);
    expect(storedFundMoves([read], new Date('2026-12-31')).map(({ symbol, filingDate, form }) => [symbol, filingDate, form])).toEqual([['TEST', '2026-11-14', '13F-HR'], ['LATE', '2026-11-20', '13F-HR/A']]);
  });

  it('says when the filing the changes compare with is more than a quarter older (#344)', () => {
    const roster = getInvestors()[0];
    const row = (period_end: string) => ({ manager_id: roster.id, period_end, filing_date: period_end, form: '13F-HR', cik: '1067983', accession: '0000950123-26-011557', positions: [], options: [] });
    const gap = mergeFilings([roster], [row('2026-09-30'), row('2026-03-31')]);
    expect(gap[0].comparedWithPeriod).toBe('2026-03-31');
    const none = mergeFilings([roster], [row('2026-09-30'), row('2026-06-30')]);
    expect(none[0].comparedWithPeriod).toBeUndefined();
  });
});
