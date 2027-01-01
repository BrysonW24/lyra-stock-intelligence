/** With no model, the reader's own stops, targets, levels and day: every one checked, and what was not is named as not checked. */
import { describe, expect, it } from 'vitest';
import type { bookPicture } from '@/lib/ai/answer-pictures';
import type { CardHolding } from '@/lib/ai/context-card';
import { dayAnswer, levelsAnswer, planAnswer } from '@/lib/ai/figures-own';
import type { WatchlistRow } from '@/types/scanner';

const AT = '2026-12-04T20:30:00Z';
const held = (symbol: string, given: Partial<CardHolding> = {}): CardHolding => ({
  symbol, quantity: 1, value: 100, weightPct: 10, price: 100, priceCurrency: 'USD', priceAsOf: AT, plan: 'no_plan', stop: null, target: null, ...given,
});
const watched = (symbol: string, level: number | null, price: number, given: Partial<WatchlistRow> = {}) =>
  ({ symbol, targetBuyZone: level, currentPrice: price, distanceToTarget: level ? 100 * (price / level - 1) : Number.NaN, priceAsOf: AT, ...given }) as WatchlistRow;

describe('stops and targets', () => {
  it('puts a holding past its stop or target first, with the close it was checked against and its day', () => {
    const { lines } = planAnswer([held('NVDA'), held('MSFT', { plan: 'inside', stop: 90, target: 120 }), held('AMD', { plan: 'at_or_below_stop', stop: 140, price: 131.2 })]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^- AMD: at or below your stop \(stop .*140\.00, last close .*131\.20 on Fri 4 Dec\)\.$/);
    expect(lines[1]).toMatch(/^- MSFT: inside your plan/);
    expect(lines[2]).toBe('- No stop or target saved: NVDA.');
  });

  it('says none is past one only of those it checked', () => {
    const { lines } = planAnswer([
      held('MSFT', { plan: 'inside', stop: 90 }), held('OLDS', { plan: 'unpriced', stop: 5, price: null }),
      held('SPLT', { plan: 'unpriced', split: 'unchecked', levelsLeftOut: true, price: null }),
    ]);
    expect(lines[0]).toBe('- The one holding checked is not at or past a stop or target.');
    expect(lines).toContain('- Not checked, because of a share split: SPLT.');
    expect(lines).toContain('- Not checked, with no recent price: OLDS.');
  });

  it('never calls an unread book an empty one', () => {
    expect(planAnswer(null).lines.join()).toContain('could not be read');
    expect(planAnswer([]).lines.join()).toContain('No holding is saved');
    expect(planAnswer([held('NVDA')]).lines).toEqual(['- No stop or target saved: NVDA.']);
  });

  it('says how many of the holdings the card did not have, since one of those may be past its stop', () => {
    const inside = held('MSFT', { plan: 'inside', stop: 90 });
    expect(planAnswer([inside], ['MSFT', 'msft', 'AMD', 'AMD', 'CRM']).lines.at(-1)).toBe('- 2 more holdings were not checked.');
    expect(planAnswer([inside], ['MSFT', 'AMD']).lines.at(-1)).toBe('- 1 more holding was not checked.');
    expect(planAnswer([inside], ['MSFT']).lines.join()).not.toContain('not checked.');
  });

  it('counts the names past the room', () => {
    const { lines } = planAnswer(Array.from({ length: 9 }, (_, index) => held(`AA${index}`, { plan: 'at_or_above_target', target: 90 })));
    expect(lines.at(-1)).toBe('- 3 more on the page.');
  });
});

describe('price levels', () => {
  it('measures the closest first and names every one it could not measure', () => {
    const { lines } = levelsAnswer([
      watched('AAPL', 200, 230), watched('MSFT', 400, 400.1), watched('CBA.AX', 150, 149), watched('NVDA', null, 100),
      watched('SPLT', 10, 20, { levelUnchecked: true }), watched('NOPE', 10, Number.NaN, { scanned: false }),
    ])!;
    expect(lines.map((line) => line.split(' your level')[0])).toEqual([
      '- MSFT: under 0.1% above', '- CBA.AX: 0.7% below', '- AAPL: 15.0% above',
      '- Not checked, because of a share split: SPLT.', '- Not checked, with no price read: NOPE.', '- No price level set: NVDA.',
    ]);
    expect(levelsAnswer([])).toBeNull();
  });
});

describe('the day', () => {
  const picture = (bars: { name: string; money: number; text: string; rest?: true; plain?: true }[]) =>
    ({ pulse: 'down 1.0% on Thursday', book: { bars, names: [], pages: [], notes: [] }, sources: [] }) as NonNullable<ReturnType<typeof bookPicture>>;

  it('names the holding that moved it the most, either way, and never the bar for the rest', () => {
    const bars = [{ name: 'AAA', money: 10, text: '+US$10' }, { name: '4 others', money: -90, text: '-US$90', rest: true as const }, { name: 'BBB', money: -20, text: '-US$20' }];
    expect(dayAnswer(picture(bars), false).lines).toEqual(['- Your portfolio: down 1.0% on Thursday.', '- BBB moved it the most: -US$20.']);
  });

  it('gives no reason when asked why, and never calls an unread day a flat one', () => {
    expect(dayAnswer(picture([]), true).lines.at(-1)).toContain('not the reasons');
    expect(dayAnswer(null, false).lines.join()).toContain('there is no figure for the day');
  });
});
