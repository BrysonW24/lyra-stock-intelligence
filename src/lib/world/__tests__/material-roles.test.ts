/** Who makes, buys or hedges a material: what earns a place on the board, and what never does. */
import { describe, expect, it } from 'vitest';
import { COMMODITIES } from '@/lib/commodities';
import rows from '@/lib/generated/material-roles.json';
import { DEAL_STEPS, hasSource, isHedged, shownRoles, sidesOf, type HedgeKind, type MaterialRole } from '@/lib/world/material-roles';

const ALL = rows as MaterialRole[];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const row = (over: Partial<MaterialRole> = {}): MaterialRole => ({
  symbol: 'AAA', name: 'Made Up Metals', material: 'Copper', makes: true, says: 'Mines copper',
  source: { kind: 'release', day: '2026-01-02', url: 'https://example.com/a' }, read: { by: 'lane one', on: '2026-12-30' }, openedAgain: { by: 'lane two', on: '2026-12-31' }, ...over,
});

describe('a row on the list', () => {
  it.each(ALL.map((each) => [`${each.name}, ${each.material}, ${each.source.day}`, each] as const))('%s names a side, a tracked material and a dated page', (_, each) => {
    expect(COMMODITIES.map(({ name }) => name)).toContain(each.material);
    expect(each.makes || each.buys).toBe(true);
    expect(each.says.trim()).not.toBe('');
    expect(each.source.url).toMatch(/^https:\/\//);
    expect(each.source.day).toMatch(DAY);
    // Nobody can read a page before it is out, nor open it again before it was first read.
    expect(each.read.by.trim()).not.toBe('');
    expect(each.read.on >= each.source.day).toBe(true);
    if (each.openedAgain) {
      expect(each.openedAgain.on >= each.read.on).toBe(true);
      expect(each.openedAgain.by.trim()).not.toBe('');
      expect(each.openedAgain.by).not.toBe(each.read.by);
    }
    if (each.source.kind === 'yearly-report') {
      expect(new URL(each.source.url).hostname).toBe('www.sec.gov');
      expect(each.source.covers).toMatch(/^Year to \d{1,2} \w{3} \d{4}$/);
    }
    if (each.deal) expect(DEAL_STEPS).toContain(each.deal.step);
  });

  it('is there once for a company, a material and a page', () => {
    const keys = ALL.map((each) => `${each.symbol} ${each.material} ${each.source.url}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('the buyers and the hedge read on 1 January 2027', () => {
  // As they show once a second lane has opened each page.
  const opened = ALL.filter(({ read }) => read.by === 'lyra-source-to-screen').map((each) => ({ ...each, openedAgain: { by: 'lane two', on: '2027-01-02' } }));

  it.each([['Gold', 'WPM'], ['Silver', 'WPM'], ['Nickel', 'TSLA'], ['Crude oil', 'PSX']])('give %s its first buyer', (material, symbol) => {
    expect(sidesOf(material, [], opened)).toMatchObject({ makes: [], buys: [{ symbol }], hedges: [] });
  });

  it('give natural gas a maker with a lowest price set', () => {
    expect(sidesOf('Natural gas', [], opened)).toMatchObject({ makes: [{ symbol: 'EQT' }], hedges: [{ symbol: 'EQT', hedge: 'floor' }], noHedge: false });
  });
});

describe('what a reader sees', () => {
  it('leaves out a page only one lane has opened, however many times', () => {
    expect(shownRoles([row({ openedAgain: null })])).toEqual([]);
    expect(shownRoles([row({ openedAgain: { by: 'lane one', on: '2026-12-31' } })])).toEqual([]);
    expect(shownRoles([row()])).toHaveLength(1);
    expect(shownRoles().every((each) => each.openedAgain)).toBe(true);
  });

  it('keeps the newest page of a company read twice, whichever comes first, but not one still unopened', () => {
    const older = row();
    const newer = row({ says: 'Newer', source: { ...older.source, day: '2026-02-13', url: 'https://example.com/b' } });
    expect(shownRoles([older, newer])).toEqual([newer]);
    expect(shownRoles([newer, older])).toEqual([newer]);
    expect(shownRoles([older, { ...newer, openedAgain: null }])).toEqual([older]);
  });

  it('gives the padlock only where this material has a price fixed ahead or a floor', () => {
    const kinds: [HedgeKind | undefined, boolean][] = [['ahead', true], ['floor', true], ['market', false], ['unclear', false], [undefined, false]];
    for (const [hedge, wanted] of kinds) expect(isHedged({ hedge }), String(hedge)).toBe(wanted);
    const sides = sidesOf('Copper', [], [row({ hedge: 'market' }), row({ symbol: 'BBB', makes: undefined, buys: true, hedge: 'ahead' })]);
    expect(sides.hedges.map(({ symbol }) => symbol)).toEqual(['BBB']);
  });

  it('counts each linked company with no page read once, and never one that has been read', () => {
    const linked = [{ symbol: 'AAA' }, { symbol: 'BBB' }, { symbol: 'CCC' }, { symbol: 'CCC' }];
    expect(sidesOf('Copper', linked, [row()]).unread).toBe(2);
    // Read, but not opened again yet: to a reader it is still not read.
    expect(sidesOf('Copper', linked, [row({ openedAgain: null })]).unread).toBe(3);
  });

  it('says no hedge was found only from a yearly report that is clear about it', () => {
    const report = { kind: 'yearly-report' as const, day: '2026-02-13', covers: 'Year to 31 Dec 2025', url: 'https://www.sec.gov/a' };
    expect(sidesOf('Copper', [], [row({ source: report })]).noHedge).toBe(true);
    expect(sidesOf('Copper', [], [row({ source: report, hedge: 'market' })]).noHedge).toBe(true);
    // A release would not say, another company's report would not either, and "some raw materials" is not an answer.
    expect(sidesOf('Copper', [], [row()]).noHedge).toBe(false);
    expect(sidesOf('Copper', [], [row({ source: report, filedBy: 'Another Company' })]).noHedge).toBe(false);
    expect(sidesOf('Copper', [], [row({ source: report }), row({ symbol: 'BBB', source: report, hedge: 'unclear' })]).noHedge).toBe(false);
    expect(sidesOf('Copper', [], [row({ source: report }), row({ symbol: 'BBB', source: report, hedge: 'ahead' })]).noHedge).toBe(false);
  });

  it('never makes a maker a buyer, and keeps each material to itself', () => {
    const sides = sidesOf('Copper', [], [row(), row({ symbol: 'BBB', material: 'Nickel' })]);
    expect([sides.makes.length, sides.buys.length]).toEqual([1, 0]);
    expect(hasSource(sides)).toBe(true);
    expect(hasSource(sidesOf('Platinum', [], [row()]))).toBe(false);
  });
});
