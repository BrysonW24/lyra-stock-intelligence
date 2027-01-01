import { describe, expect, it } from 'vitest';
import leadReports from '@/lib/generated/chain-reports.json';
import moreReports from '@/lib/generated/chain-more-reports.json';
import { companySupply, NAMED_EXAMPLES, supplyRecords, supplySymbol, twoStepsThrough, type SupplyRecord } from '../supply-records';

const DAY = '2026-12-31';
const pair = ({ supplier, customer }: SupplyRecord) => `${supplier} > ${customer}`;
const steps = (link: string, day = DAY) => twoStepsThrough(link, day).map(({ first, second }) => `${first.supplier} > ${second.supplier} > ${second.customer}`);

describe('what was supplied', () => {
  const named = [...leadReports, ...moreReports].filter((report) => 'supplier' in report && report.supplier);

  it('is said on every record that names a supplier, and on no other', () => {
    expect(named.filter((report) => !('product' in report && report.product))).toEqual([]);
    expect(leadReports.filter((report) => !('product' in report)).map(({ id }) => id)).toEqual(['q-enablers']);
  });

  it('uses only words and numbers the record itself gives', () => {
    const plain = (words: string) => words.toLowerCase().replace(/[‘’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const stem = (word: string) => word.replace(/(es|s|ing)$/, '');
    const extra = named.flatMap((report) => {
      const given = new Set(plain(`${report.finding} ${report.kind}`).map(stem));
      const words = plain('product' in report ? report.product! : '').filter((word) => /\d/.test(word) || word.length > 3);
      return words.filter((word) => !given.has(stem(word))).map((word) => `${'supplier' in report ? report.supplier : ''}: ${word}`);
    });
    // Amazon's page says "AWS technologies", and names its own Trainium and Graviton chips. The record quotes only the sum.
    expect(extra).toEqual(['Amazon Web Services: technology', 'Amazon Web Services: including', 'Amazon Web Services: chips']);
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
    expect(only!.first).toMatchObject({ supplier: 'Blue Origin', customer: 'United Launch Alliance', product: 'BE-4 engines', stage: 'delivered', published: '2022-10-31' });
    expect(only!.second).toMatchObject({ supplier: 'United Launch Alliance', customer: 'Amazon', product: '38 launches', stage: 'agreed', published: '2022-04-05' });
    expect(only!.first.url).not.toBe(only!.second.url);
  });

  it('shows from the link at either end', () => {
    expect(steps('space-rocket-engines')).toEqual(['Blue Origin > United Launch Alliance > Amazon']);
    expect(steps('space-launch-providers')).toEqual(['Blue Origin > United Launch Alliance > Amazon']);
    expect(steps('min-processing-refining').sort()).toEqual(['Aurubis > Prysmian > Eastern Green Link 2', 'Viscaria > Aurubis > Prysmian']);
  });

  it('never joins a part to its parent', () => {
    // Synopsys sells to Amazon and Amazon Web Services sells to Anthropic: two names, so no record joins them.
    expect(steps('semi-eda-ip')).toEqual([]);
    expect(steps('agi-hyperscalers')).toEqual(['Marvell > Amazon Web Services > Anthropic']);
  });

  it('is empty where no second record is held', () => {
    expect(steps('nuc-uranium-miners')).toEqual([]);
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
