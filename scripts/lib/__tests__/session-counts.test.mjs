/**
 * One real market day, Thursday 31 December 2026: Radar counted 98 names as 15 up, 81 down and 2 flat, and Updates 61 as 11,
 * 49 and 1. The live pages gave these on 1 January 2027 (scripts/check-session-counts.mjs). Only the counts are kept: which
 * name rose is made up here, and no price or move is saved.
 */
import { describe, expect, it } from 'vitest';
import { checkBreadth } from '@/lib/ai/breadth';
import { matchSession, radarCounts, updatesCounts } from '../session-counts.mjs';

const LISTED = Array.from({ length: 62 }, (_, i) => `L${i}`);
const sidesOf = (names, up, down) => names.map((symbol, i) => [symbol, i < up ? 'up' : i < up + down ? 'down' : 'flat']);
/** L61 is the company that had left the market: Updates lists it and neither page read it. */
const DOTS = [...sidesOf(LISTED.slice(0, 61), 11, 49), ...sidesOf(Array.from({ length: 37 }, (_, i) => `R${i}`), 4, 32)];

const radarPage = ({ day = 'Thu 31 Dec', dots = DOTS, said = '15 names rose, 81 fell, 2 flat, 0 unread' } = {}) => `
  <script>"Movers strip Fri 1 Jan close"</script><h2 class="a">Movers strip</h2><p>${day}<!-- --> close</p>
  <div role="img" aria-label="${said}. The middle move was 0.0%.">${dots.map(([symbol, side]) => `<i data-mover="${symbol}" data-side="${side}" class="b"></i>`).join('')}</div>`;
const updatesPage = ({ day = 'Thu 31 Dec', said = '11 higher, 49 lower, 1 flat', read = '61 of 62 names read' } = {}) =>
  `<p>US session · <!-- -->${day}</p><div role="img" aria-label="${said}"></div><p>${read} · 1 flat</p>`;
const match = (radar, updates) => matchSession(radarCounts(radarPage(radar)), updatesCounts(updatesPage(updates)), LISTED);

describe('31 December 2026, as the live pages counted it', () => {
  it('has the same counts for the same names, though Radar scans more', () => {
    expect(radarCounts(radarPage())).toMatchObject({ day: 'Thu 31 Dec', up: 15, down: 81, flat: 2, unread: 0 });
    expect(updatesCounts(updatesPage())).toEqual({ day: 'Thu 31 Dec', read: 61, up: 11, down: 49, flat: 1 });
    expect(match()).toEqual({ comparable: true, faults: [], names: 61, notOnRadar: ['L61'] });
  });

  it('is what Ask corrects a wrong claim to', () => {
    const given = '- The session: 61 of 62 listed names read. 11 closed higher, 49 lower, 1 flat.';
    const wrong = checkBreadth('Most names rose.', given);
    expect(wrong.corrected).toBe(1);
    expect(wrong.text).toContain('11 rose, 49 fell and 1 was flat.');
    expect(checkBreadth('Most names fell.', given)).toEqual({ text: 'Most names fell.', corrected: 0 });
  });
});

describe('what it finds', () => {
  it('one name on the other side', () => {
    const dots = DOTS.map(([symbol, side]) => [symbol, symbol === 'L0' ? 'down' : side]);
    expect(match({ dots, said: '14 names rose, 82 fell, 2 flat, 0 unread' }).faults).toEqual([
      "Updates says 11 up and Radar's dots for the same names say 10", "Updates says 49 down and Radar's dots for the same names say 50",
    ]);
  });

  it('a count that is not what is drawn', () =>
    expect(match({ said: '16 names rose, 80 fell, 2 flat, 0 unread' }).faults).toEqual(['Radar says 16 up and draws 15', 'Radar says 80 down and draws 81']));

  it('a name one page read and the other did not', () =>
    expect(match({ dots: DOTS.filter(([symbol]) => symbol !== 'L60'), said: '15 names rose, 81 fell, 1 flat, 1 unread' }).faults).toEqual([
      "Updates says 1 flat and Radar's dots for the same names say 0", 'Updates read 61 names and Radar drew 60 of them',
    ]));

  it('two different days, which it does not compare', () =>
    expect(match({ day: 'Fri 1 Jan' })).toEqual({ comparable: false, faults: ['Radar is on Fri 1 Jan and Updates on Thu 31 Dec'] }));

  it.each([['', '<p>Redirecting</p>'], ['a strip with no dots', radarPage({ dots: [] })]])('nothing to count on Radar: %s', (_, html) => expect(radarCounts(html)).toBeNull());

  it('nothing to count on Updates', () => expect(updatesCounts('<p>US session · Thu 31 Dec</p>')).toBeNull());
});
