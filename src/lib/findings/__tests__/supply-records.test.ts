import { describe, expect, it } from 'vitest';
import leadReports from '@/lib/generated/chain-reports.json';
import moreReports from '@/lib/generated/chain-more-reports.json';
import { companySupply, NAMED_EXAMPLES, supplyRecords, supplySymbol, twoStepsThrough, type SupplyRecord } from '../supply-records';

const DAY = '2026-12-31';
const pair = ({ supplier, customer }: SupplyRecord) => `${supplier} > ${customer}`;
const steps = (link: string, day = DAY) => twoStepsThrough(link, day).map(({ supplier, company, customer }) => `${supplier} > ${company} > ${customer}`);

describe('what was supplied', () => {
  const named = [...leadReports, ...moreReports].filter((report) => 'supplier' in report && report.supplier);

  it('is said on every record that names a supplier, and on no other', () => {
    expect(named.filter((report) => !('product' in report && report.product))).toEqual([]);
    expect(leadReports.filter((report) => !('product' in report)).map(({ id }) => id)).toEqual(['q-enablers']);
  });

  it('has a form short enough for a small card, in the same words', () => {
    for (const report of named) {
      const short = 'short' in report ? report.short! : '';
      expect(short).toBeTruthy();
      expect(short.length).toBeLessThanOrEqual(18);
    }
  });

  it('uses only words and numbers the record itself gives', () => {
    const plain = (words: string) => words.toLowerCase().replace(/[‘’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const stem = (word: string) => word.replace(/(es|s|ing)$/, '');
    const extra = named.flatMap((report) => {
      const given = new Set(plain(`${report.finding} ${report.kind}`).map(stem));
      const words = plain('product' in report ? `${report.product!} ${report.short!}` : '').filter((word) => /\d/.test(word) || word.length > 3);
      return words.filter((word) => !given.has(stem(word))).map((word) => `${'supplier' in report ? report.supplier : ''}: ${word}`);
    });
    expect(extra).toEqual([]);
  });
});

describe('a company’s own records', () => {
  it('reads one record from both ends', () => {
    expect(companySupply('AMD', DAY).supplies.map(pair)).toEqual(['AMD > Oracle']);
    expect(companySupply('orcl', DAY).suppliedBy.map(pair)).toEqual(['AMD > Oracle']);
    expect(companySupply('AMD', DAY).suppliedBy).toEqual([]);
  });

  it('counts a part as its company, and lists the newest first', () => {
    const amazon = companySupply('AMZN', DAY);
    expect(amazon.supplies.map(pair)).toEqual(['Amazon Web Services > Anthropic']);
    expect(amazon.suppliedBy.map(pair)).toEqual(['Synopsys > Amazon', 'Marvell > Amazon Web Services', 'United Launch Alliance > Amazon', 'Blue Origin > Amazon']);
  });

  it('leaves out a part that has its own listing or other owners', () => {
    expect(supplySymbol('GE Vernova T&D India')).toBeNull();
    expect(supplySymbol('GE Hitachi')).toBeNull();
    expect(companySupply('GEV', DAY).supplies.map(pair)).toEqual(['GE Vernova > Técnicas Reunidas and Orascom Construction']);
  });

  it('lists a supply named at two links of a chain once', () => {
    expect(companySupply('NVDA', DAY).suppliedBy.map(pair).sort()).toEqual(['Amkor > NVIDIA', 'TSMC > NVIDIA']);
  });

  it('finds the records of an Australian listing, and of both classes of Alphabet share', () => {
    expect(companySupply('LYC.AX', DAY).supplies).toHaveLength(1);
    expect(companySupply('S32.AX', DAY).suppliedBy).toHaveLength(1);
    expect(companySupply('ORG.AX', DAY).suppliedBy).toHaveLength(1);
    const google = companySupply('GOOGL', DAY);
    expect(google.supplies.length + google.suppliedBy.length).toBeGreaterThan(0);
    expect(companySupply('GOOG', DAY)).toEqual(google);
  });

  it('is empty for a company with no record, even one that shares a link with others', () => {
    expect(companySupply('MSTR', DAY)).toEqual({ supplies: [], suppliedBy: [] });
  });

  it('ties every ticker to a name a record really uses', () => {
    const names = new Set([...[...leadReports, ...moreReports].flatMap((report) => [('supplier' in report && report.supplier) || '', ('customer' in report && report.customer) || '']), ...Object.values(NAMED_EXAMPLES).flatMap(({ supplier, customer }) => [supplier, customer])]);
    for (const name of ['TSMC', 'Google', 'Pratt & Whitney', 'onsemi', 'Planet', 'Dell']) {
      expect(names.has(name)).toBe(true);
      expect(supplySymbol(name)).toBeTruthy();
    }
    expect(supplySymbol('constructor')).toBeNull();
  });
});

describe('two steps through a link', () => {
  it('joins two records that meet at one company, each with its own source', () => {
    const [only] = twoStepsThrough('space-rocket-engines', DAY);
    expect(only!.first!).toMatchObject({ supplier: 'Blue Origin', customer: 'United Launch Alliance', product: 'BE-4 engines', stage: 'delivered', published: '2022-10-31' });
    expect(only!.second!).toMatchObject({ supplier: 'United Launch Alliance', customer: 'Amazon', product: '38 launches', stage: 'agreed', published: '2022-04-05' });
    expect(only!.first!.url).not.toBe(only!.second!.url);
  });

  it('shows from the link at either end', () => {
    expect(steps('space-rocket-engines')).toEqual(['Blue Origin > United Launch Alliance > Amazon']);
    expect(steps('space-launch-providers')[0]).toBe('Blue Origin > United Launch Alliance > Amazon');
    expect(steps('min-processing-refining').sort()).toEqual(['Aurubis > Prysmian > Eastern Green Link 2', 'Viscaria > Aurubis > Prysmian']);
  });

  it('never joins a part to its parent', () => {
    // Synopsys sells to Amazon and Amazon Web Services sells to Anthropic: two names, so no record joins them.
    expect(steps('semi-eda-ip')).toEqual(['Synopsys > Amazon > null']);
    expect(steps('agi-hyperscalers')).toEqual(['Marvell > Amazon Web Services > Anthropic']);
  });

  it('keeps a step with no record as null, so a screen can say it is not known', () => {
    expect(twoStepsThrough('nuc-uranium-miners', DAY)).toEqual([expect.objectContaining({ supplier: 'Cameco', company: 'Bruce Power', customer: null, second: null })]);
    expect(twoStepsThrough('nuc-uranium-miners', DAY)[0]!.first).toMatchObject({ supplierSymbol: 'CCJ', customerSymbol: null, short: 'Uranium' });
  });

  it('names a maker with no sale record only where the record says its part is inside', () => {
    const [only] = twoStepsThrough('agi-neoclouds', DAY);
    expect(only).toMatchObject({ supplier: 'NVIDIA', company: 'Dell', customer: 'CoreWeave', first: null });
    expect(only!.second!.finding).toContain('NVIDIA');
    // It is not a sale by NVIDIA, so it is never listed as one.
    expect(companySupply('NVDA', DAY).supplies).toEqual([]);
    const named = [...leadReports, ...moreReports].filter((report) => 'holds' in report);
    for (const report of named) expect(report.finding).toContain('holds' in report ? report.holds : '');
  });

  it('lists every supply at a link, those with both records first', () => {
    expect(steps('space-launch-providers').slice(1).sort()).toEqual(['Blue Origin > Amazon > null', 'Rocket Lab > Synspective > null', 'SpaceX > Planet > null']);
  });

  it('is empty at a link with no record', () => {
    expect(steps('cyber-platforms')).toEqual([]);
  });
});

describe('a record is not shown before its day', () => {
  it('waits for the day its source was published, and an example for the day it was checked', () => {
    expect(supplyRecords('2022-04-04').map(pair)).not.toContain('United Launch Alliance > Amazon');
    expect(supplyRecords('2022-04-05').map(pair)).toContain('United Launch Alliance > Amazon');
    expect(supplyRecords('2026-12-27').map(pair)).not.toContain('TSMC > NVIDIA');
    expect(supplyRecords('2026-12-28').map(pair)).toContain('TSMC > NVIDIA');
    expect(steps('space-rocket-engines', '2022-10-30')).toEqual([]);
  });
});
