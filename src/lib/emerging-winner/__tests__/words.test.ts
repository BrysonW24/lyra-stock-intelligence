import { describe, expect, it } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { areaSourceWords, areaWords, effectWords, labelWords, missingAreas, nameLine, strengthWord } from '@/lib/emerging-winner/words';

describe('the Emerging Winner model in plain words', () => {
  it('names every area the sample run scores in everyday words, never the model label with a slash', () => {
    const keys = new Set(DEMO_QUEUE.queue.flatMap((r) => r.domains.map((d) => [d.key, d.label] as const)).map(([k, l]) => `${k}|${l}`));
    for (const pair of keys) {
      const [key, label] = pair.split('|') as [string, string];
      expect(areaWords(key, label)).not.toMatch(/\//);
    }
    expect(areaWords('capital', 'Capital / survivability')).toBe('Cash to last');
  });

  it('keeps the model label for an area it has no words for', () => {
    expect(areaWords('new_area', 'New area')).toBe('New area');
    expect(areaWords('new_area')).toBe('new area');
  });

  it('names a missing area from the engine\'s "label - reason" line, without the reason', () => {
    const domains = [{ key: 'capital', label: 'Capital / survivability' }];
    expect(missingAreas(['Capital / survivability - no SEC EDGAR balance-sheet / dilution pipeline yet'], domains)).toEqual(['Cash to last']);
    expect(missingAreas(['Brand new - no data yet'], domains)).toEqual(['Brand new']);
    expect(labelWords('Capital / survivability', domains)).toBe('Cash to last');
  });

  it('says which way an area moved the likeness, and never a move of 0', () => {
    expect([15.8, -21.2, 0.4, -0.4].map(effectWords)).toEqual(['Adds 16 to the likeness', 'Takes 21 off the likeness', 'Barely moves the likeness', 'Barely moves the likeness']);
  });

  it('says where every area the model scores gets its figures and the day they were read, or that there are none', () => {
    const keys = [...new Set(DEMO_QUEUE.queue.flatMap((r) => r.domains.map((d) => d.key)))];
    expect(keys).toHaveLength(10);
    // 8pm UTC on 24 Dec is the 25th in Sydney, the day the page gives the run.
    for (const key of keys.filter((each) => each !== 'adoption')) expect(areaSourceWords({ key, score: 50 }, '2026-12-24T20:00:00Z', 'NWR')).toMatch(/^.+: .*(Yahoo Finance|SEC|USAspending).*, read 25 Dec$/);
    expect(areaSourceWords({ key: 'government', score: 0 }, '2026-12-24T20:00:00Z', 'NWR')).toBe('US federal contracts: USAspending, read 25 Dec');
    expect(areaSourceWords({ key: 'government', score: null }, '2026-12-24T20:00:00Z', 'NWR')).toBe('No figures read for this name');
    expect(areaSourceWords({ key: 'adoption', score: null }, '2026-12-24T20:00:00Z', 'NWR')).toBe('Lyra has no source for this yet');
    // An area added later has a source only once it is written down.
    expect(areaSourceWords({ key: 'new_area', score: 50 }, '2026-12-24T20:00:00Z', 'NWR')).toBeUndefined();
  });

  it('never names the SEC for a name listed outside the US, which files nothing there', () => {
    const from = (key: string) => areaSourceWords({ key, score: 50 }, '2026-12-24T20:00:00Z', 'XRO.AX');
    expect(['business_quality', 'capital', 'theme', 'technical'].map(from)).toEqual([
      'Company accounts: Yahoo Finance, read 25 Dec', 'Company accounts: Yahoo Finance, read 25 Dec', "Industry: Yahoo Finance and Lyra's own list, read 25 Dec", 'Daily closes: Yahoo Finance, read 25 Dec',
    ]);
  });

  it('words strength as Strong from 70, Medium from 40, Weak below, and says when an area is not assessed', () => {
    expect([70, 69.9, 40, 39.9, 0].map(strengthWord)).toEqual(['Strong', 'Medium', 'Medium', 'Weak', 'Weak']);
    expect(strengthWord(null)).toBe('Not assessed');
    expect(strengthWord(Number.NaN)).toBe('Not assessed');
  });

  it('says the company when the scan list knows it, the model type otherwise, and nothing for an untyped name', () => {
    expect(nameLine('Space infrastructure', 'Example Co · Space')).toBe('Example Co · Space');
    expect(nameLine('Space infrastructure')).toBe('Space infrastructure');
    expect(nameLine('Unclassified (needs data)')).toBeUndefined();
  });
});
