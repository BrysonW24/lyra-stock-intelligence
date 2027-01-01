import { describe, expect, it } from 'vitest';
import { holdingLinks, isOldRecord, linkRecords, linksLine, recordSlug } from '../holding-links';
import { supplyRecords } from '../supply-records';

const DAY = '2026-12-31';
const records = linkRecords(supplyRecords(DAY));
const links = (...symbols: string[]) => holdingLinks(symbols, records);

describe('links between holdings', () => {
  it('finds the customer several holdings supply, with one record for each', () => {
    const { shared } = links('TSM', 'AMKR', 'MP', 'CBA.AX');
    expect(shared.map(({ name, symbol, from }) => [name, symbol, from.map(({ supplierSymbol }) => supplierSymbol).sort()])).toEqual([
      ['Apple', 'AAPL', ['AMKR', 'MP', 'TSM']],
      ['NVIDIA', 'NVDA', ['AMKR', 'TSM']],
    ]);
  });

  it('counts a part of a company as that company, and calls it by the company\'s own name', () => {
    expect(links('SNPS', 'MRVL').shared.map(({ name, symbol }) => [name, symbol])).toEqual([['Amazon', 'AMZN']]);
  });

  it('finds a customer with no ticker', () => {
    expect(links('RTX', 'AVAV').shared.map(({ name, symbol }) => [name, symbol])).toEqual([['US Army', null]]);
  });

  it('finds one holding that supplies another, in the way the goods go', () => {
    expect(links('ORCL', 'AMD').supplies.map(({ supplierSymbol, customerSymbol }) => [supplierSymbol, customerSymbol])).toEqual([['AMD', 'ORCL']]);
    expect(links('ORCL', 'AMD').shared).toEqual([]);
  });

  it('finds none for one supplier alone, for the same share twice, or for names no record ties together', () => {
    expect(links('TSM')).toEqual({ shared: [], supplies: [] });
    expect(links('TSM', 'tsm')).toEqual({ shared: [], supplies: [] });
    expect(links('CBA.AX', 'CSL.AX', 'MSTR')).toEqual({ shared: [], supplies: [] });
  });

  it('reads both classes of Alphabet share as one company', () => {
    const toGoogle = [{ supplier: 'A Maker', supplierSymbol: 'AAA', customer: 'Google', customerSymbol: 'GOOGL', short: 'Parts' }];
    expect(holdingLinks(['AAA', 'GOOG'], toGoogle).supplies).toHaveLength(1);
    expect(holdingLinks(['GOOG', 'GOOGL'], toGoogle)).toEqual({ shared: [], supplies: [] });
  });

  it('never calls NVIDIA a supplier to Dell: its part is only inside what Dell sold', () => {
    expect(links('NVDA', 'DELL')).toEqual({ shared: [], supplies: [] });
  });

  it('says each in a few words, and never that there are none', () => {
    expect(linksLine(links('TSM', 'AMKR', 'MP'))).toBe('3 lead to Apple');
    expect(linksLine(links('AMD', 'ORCL'))).toBe('1 link between two holdings');
    expect(linksLine(links('CBA.AX', 'CSL.AX'))).toBe('No links found in the records');
  });
});

describe('a record\'s address', () => {
  it('is plain letters, one to a pair of companies', () => {
    expect(recordSlug({ supplier: 'GE Vernova', customer: 'Técnicas Reunidas and Orascom Construction' })).toBe('ge-vernova-to-tecnicas-reunidas-and-orascom-construction');
    expect(new Set(records.map(recordSlug)).size).toBe(records.length);
  });
});

describe('an old record', () => {
  it('is over three years from today, and not on the day itself', () => {
    expect(isOldRecord('2023-11-30', '2026-11-30')).toBe(false);
    expect(isOldRecord('2023-11-30', '2026-12-01')).toBe(true);
  });
});
