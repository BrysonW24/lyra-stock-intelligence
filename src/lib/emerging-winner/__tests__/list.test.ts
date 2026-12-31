/** The Rising names page is sent each row's words, never the stored companies: a run of 300 comes to over 2 MB. */
import { describe, expect, it } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { listOf, rankedByTheme } from '@/lib/emerging-winner/list';
import type { EmergingWinnerQueue, EmergingWinnerResult } from '@/lib/emerging-winner/types';

const passed = DEMO_QUEUE.queue.find((r) => r.surfaced)!;
const held = DEMO_QUEUE.queue.find((r) => !r.surfaced)!;
const run = (queue: EmergingWinnerResult[]): EmergingWinnerQueue => ({ ...DEMO_QUEUE, demo: false, generated_at: '2026-12-22T20:00:00Z', engine_version: 'ew-test', queue });

describe('the list of a run', () => {
  it('is a small part of the run behind it, and holds nothing of a company but its row', () => {
    const whole = run(Array.from({ length: 300 }, (_, i) => ({ ...(i % 3 ? passed : held), symbol: `T${i}` })));
    const list = listOf(whole);
    expect(list.rows).toHaveLength(300);
    expect(JSON.stringify(whole).length).toBeGreaterThan(2_000_000);
    expect(JSON.stringify(list).length).toBeLessThan(60_000);
    for (const row of list.rows) expect(Object.keys(row).sort()).toEqual(['driver', 'gate', 'group', 'kind', 'line', 'surfaced', 'symbol', 'theme']);
  });

  it('keeps the engine\'s order, with the names a gate held back after every ranked one', () => {
    const list = listOf(run([{ ...held, symbol: 'HELD' }, { ...passed, symbol: 'ONE' }, { ...passed, symbol: 'TWO' }]));
    expect(list.rows.map(({ symbol, surfaced }) => [symbol, surfaced])).toEqual([['ONE', true], ['TWO', true], ['HELD', false]]);
  });

  it('gives a held-back name the gate that blocked it, or the first it did not pass, and never a reason to like it', () => {
    const gate = (label: string, verdict: 'pass' | 'review' | 'block') => ({ key: label, label, verdict, penalty: 0, reasons: [] });
    const gated = (symbol: string, gates: ReturnType<typeof gate>[]) => ({ ...held, symbol, risk: { ...held.risk, gates } });
    const list = listOf(run([
      gated('BLOCKED', [gate('Cash', 'review'), gate('Hype', 'block')]),
      gated('REVIEWED', [gate('Trading', 'pass'), gate('Cash', 'review')]),
      gated('UNSAID', []),
    ]));
    expect(list.rows.map(({ gate: which, driver }) => [which, driver])).toEqual([['Hype', null], ['Cash', null], [null, null]]);
  });

  it('names a company by the scan\'s line and group, then by the model\'s type, and says when some have neither', () => {
    const list = listOf(run([
      { ...passed, symbol: 'KNOWN', archetype: 'Robotics Platform' },
      { ...passed, symbol: 'TYPED', archetype: 'Robotics Platform' },
      { ...passed, symbol: 'NEITHER', archetype: 'Unclassified (learned archetype model not yet trained)' },
    ]), { KNOWN: 'Known Co · Software', OTHER: 'Not in this run' }, { KNOWN: 'Software', OTHER: 'Banks' });
    expect(list.rows.map(({ line, group }) => [line, group])).toEqual([['Known Co · Software', 'Software'], ['Robotics Platform', 'Robotics Platform'], [null, null]]);
    expect(list.someUntyped).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/Not in this run|Banks/);
    expect(listOf(run([{ ...passed, archetype: 'Robotics Platform' }])).someUntyped).toBe(false);
  });

  it('names a company as the SEC has it filed, for a name neither the scan nor the research knows, and groups it by that industry', () => {
    const untyped = 'Unclassified (no type)';
    const filed = (symbol: string, company: EmergingWinnerResult['company'], archetype = untyped) => ({ ...passed, symbol, archetype, company });
    const list = listOf(run([
      filed('SHOUTS', { name: 'NORTHWIND ROBOTICS CORP /DE/', sic: 3674 }),
      filed('MIXED', { name: 'AlphaTide Holdings, Inc.', sic: 7372 }, 'Robotics Platform'),
      filed('SCANNED', { name: 'KNOWN CO', sic: 2834 }),
      filed('THEMED', { name: 'THEMED LTD', sic: 4911 }),
      // A code in no group of ours, a name with no code, and a run from before the job kept them.
      filed('ODD', { name: 'D-ODD LTD', sic: 6770 }), filed('NAMELESS', { exchange: 'NYSE' }), filed('OLDER', undefined, 'Robotics Platform'),
    ]), { SCANNED: 'Known Co · AI infrastructure' }, { SCANNED: 'AI infrastructure' }, { themes: [{ slug: 'power', name: 'Power', label: 'Power' }], names: { THEMED: { theme: 'power', company: 'Themed Grid' } } });
    expect(list.rows.map(({ line, group, kind }) => [line, group, kind])).toEqual([
      ['Northwind Robotics Corp', 'Semiconductors', 'semiconductors'],
      ['AlphaTide Holdings, Inc.', 'Software', 'software'],
      ['Known Co · AI infrastructure', 'Medicines', 'medicines'],
      ['Themed Grid', 'Utilities', 'utilities'],
      // A name with no industry has no chip of its own among them, not even its type.
      ['D-Odd Ltd', null, null], [null, null, null], ['Robotics Platform', null, null],
    ]);
    expect(list.someUntyped).toBe(true);
    // Named by the company, a name with no type has nothing left to explain.
    expect(listOf(run([filed('SHOUTS', { name: 'NORTHWIND ROBOTICS CORP', sic: 3674 })])).someUntyped).toBe(false);
  });

  it('gives each name the theme the research files it under, and the themes in the run by how many ranked names they hold', () => {
    const themes = ['power', 'space', 'chips', 'empty'].map((slug) => ({ slug, name: slug, label: slug }));
    const names = {
      ONE: { theme: 'space', company: 'One Rockets' }, TWO: { theme: 'space', company: 'Two Rockets' }, THREE: { theme: 'power', company: 'Three Grid' },
      HELD: { theme: 'chips', company: 'Held Chips' }, ELSE: { theme: 'empty', company: 'Not in this run' },
    };
    const queue = ['THREE', 'ONE', 'NONE', 'TWO'].map((symbol) => ({ ...passed, symbol, archetype: 'Robotics Platform' }));
    const list = listOf(run([...queue, { ...held, symbol: 'HELD', archetype: 'Unclassified (no type)' }]), { TWO: 'Two Rockets · Software' }, {}, { themes, names });
    expect(list.rows.map(({ symbol, theme, line }) => [symbol, theme, line])).toEqual([
      ['THREE', 'power', 'Three Grid'], ['ONE', 'space', 'One Rockets'], ['NONE', null, 'Robotics Platform'],
      ['TWO', 'space', 'Two Rockets · Software'], ['HELD', 'chips', 'Held Chips'],
    ]);
    expect(list.themes.map(({ slug }) => slug)).toEqual(['space', 'power', 'chips']);
    expect([...rankedByTheme(list.rows)]).toEqual([['power', 1], ['space', 2]]);
    expect(JSON.stringify(list)).not.toMatch(/Not in this run|empty/);
  });
});
