/** The rules of a rule set as bands: where each band and each mark falls, and what the band says is in it. */
import { describe, expect, it } from 'vitest';
import { DIRECTION_LINE, ruleBand, ruleDirection, ruleWords } from '@/components/strategy/rule-bands';
import { demoDashboardData } from '@/lib/demo-data';
import { PRESET_STRATEGIES, type StrategyRule } from '@/lib/strategy';
import type { SignalRow } from '@/types/scanner';

const named = (symbol: string, figures: Partial<SignalRow>): SignalRow => ({ ...demoDashboardData.signals[0], symbol, ...figures });
const adobe = named('ADBE', { rsi: 41, distanceFromLow: 6.2, volumeRatio: 1.7 });
const close = (value: number) => Number(value.toFixed(4));

describe('a rule as a band', () => {
  it('draws the RSI range on 0 to 100 and names the one match with its reading, as the drawing does', () => {
    const band = ruleBand({ field: 'rsi', operator: 'between', value: [35, 50] }, [adobe], true)!;
    expect(band).toMatchObject({ field: 'rsi', words: 'RSI between 35 and 50', from: 0.35, to: 0.5, figure: 'ADBE 41' });
    expect(band.marks).toEqual([0.41]);
  });

  it('gives "within 10% of the low" a third of its track, and the name its own distance', () => {
    const band = ruleBand({ field: 'distanceFromLow', operator: 'lte', value: 10 }, [adobe], true)!;
    expect(band.words).toBe('Price within 10% of its 60-day low');
    expect([band.from, close(band.to)]).toEqual([0, 0.3333]);
    expect(band.marks.map(close)).toEqual([0.2067]);
    expect(band.figure).toBe('ADBE +6.2%');
  });

  it('runs an open side to the end of the scale', () => {
    expect(ruleBand({ field: 'rsi', operator: 'lt', value: 30 }, [], true)).toMatchObject({ words: 'RSI below 30', from: 0, to: 0.3 });
    expect(ruleBand({ field: 'score', operator: 'gte', value: 70 }, [], true)).toMatchObject({ words: 'Score 70 or more', from: 0.7, to: 1 });
    expect(ruleBand({ field: 'volumeRatio', operator: 'gte', value: 0.9 }, [adobe], true)).toMatchObject({ words: 'Volume at least 0.9x usual', from: 0.3, to: 1, figure: 'ADBE 1.7x' });
  });

  it('puts nought in the middle for a price against its average', () => {
    const below = ruleBand({ field: 'priceVsSma20', operator: 'lt', value: -8 }, [], true)!;
    expect([below.words, below.from, below.to]).toEqual(['Price more than 8% below its 20-day average', 0, 0.3]);
    const near = ruleBand({ field: 'priceVsSma200', operator: 'between', value: [-2, 2] }, [], true)!;
    expect([near.from, near.to]).toEqual([0.45, 0.55]);
    const change = ruleBand({ field: 'rsiDelta', operator: 'between', value: [-5, 5] }, [named('AAA', { rsiDelta: 1.5 })], true)!;
    expect([change.words, close(change.from), close(change.to), change.marks, change.figure]).toEqual(['RSI change between -5 and 5', 0.3333, 0.6667, [0.55], 'AAA +1.5']);
  });

  it('widens the scale for a name past it, so no mark is moved to fit', () => {
    const busy = named('BBB', { volumeRatio: 6 });
    const band = ruleBand({ field: 'volumeRatio', operator: 'gte', value: 0.9 }, [adobe, busy], true)!;
    expect(band.from).toBe(0.15);
    expect(band.marks.map(close)).toEqual([0.2833, 1]);
    const far = ruleBand({ field: 'priceVsSma200', operator: 'gt', value: 2 }, [named('CCC', { priceVsSma200: 40 })], true)!;
    expect([close(far.from), far.to, far.marks]).toEqual([0.525, 1, [1]]);
  });

  it('says how many sit in the band, none, or that nothing was checked', () => {
    const rule: StrategyRule = { field: 'rsi', operator: 'between', value: [30, 50] };
    expect(ruleBand(rule, [adobe, named('AMD', { rsi: 46 }), named('TXN', { rsi: 33 })], true)).toMatchObject({ figure: '3 names', marks: [0.41, 0.46, 0.33] });
    expect(ruleBand(rule, [], true)).toMatchObject({ figure: 'No names', marks: [] });
    expect(ruleBand(rule, [], false)).toMatchObject({ figure: 'Not checked', marks: [] });
  });

  it('is no band for a setup state, a direction, or a change with no scale', () => {
    expect(ruleBand({ field: 'status', operator: 'eq', value: 'watchlist_setup' }, [adobe], true)).toBeNull();
    expect(ruleBand({ field: 'status', operator: 'ne', value: 'strong_setup' }, [adobe], true)).toBeNull();
    expect(ruleBand({ field: 'histDelta', operator: 'gt', value: 0 }, [adobe], true)).toBeNull();
    expect(ruleBand({ field: 'rsiDelta', operator: 'gt', value: 0 }, [adobe], true)).toBeNull();
    expect(ruleBand({ field: 'histDelta', operator: 'lte', value: 0.01 }, [adobe], true)).toBeNull();
  });

  it('draws at least one band for every preset, each inside its track', () => {
    for (const strategy of PRESET_STRATEGIES) {
      const bands = strategy.rules.flatMap((rule) => ruleBand(rule, demoDashboardData.signals, true) ?? []);
      expect(bands.length, strategy.name).toBeGreaterThan(0);
      for (const band of bands) {
        expect(band.from, `${strategy.name}: ${band.words}`).toBeGreaterThanOrEqual(0);
        expect(band.to, `${strategy.name}: ${band.words}`).toBeLessThanOrEqual(1);
        expect(band.to, `${strategy.name}: ${band.words}`).toBeGreaterThan(band.from);
        for (const mark of band.marks) expect(mark >= 0 && mark <= 1, `${strategy.name}: ${band.words} mark ${mark}`).toBe(true);
      }
    }
  });
});

describe('a rule that is only a direction', () => {
  it('is up or down against nought, and nothing for any other rule', () => {
    expect(ruleDirection({ field: 'histDelta', operator: 'gt', value: 0 })).toBe('up');
    expect(ruleDirection({ field: 'rsiDelta', operator: 'gt', value: 0 })).toBe('up');
    expect(ruleDirection({ field: 'rsiDelta', operator: 'lt', value: 0 })).toBe('down');
    expect(ruleDirection({ field: 'histDelta', operator: 'lte', value: 0.01 })).toBeNull();
    expect(ruleDirection({ field: 'rsiDelta', operator: 'between', value: [-5, 5] })).toBeNull();
    expect(ruleDirection({ field: 'rsi', operator: 'gt', value: 0 })).toBeNull();
  });

  it('draws a line that ends where its word says: higher for rising, lower for falling', () => {
    expect(DIRECTION_LINE.up.at(-1)!).toBeGreaterThan(DIRECTION_LINE.up[0]);
    expect(DIRECTION_LINE.down.at(-1)!).toBeLessThan(DIRECTION_LINE.down[0]);
  });
});

describe('a rule in one line', () => {
  it('joins what it checks to what it needs, as a reader says it', () => {
    expect(PRESET_STRATEGIES[0].rules.map(ruleWords)).toEqual(['RSI between 30 and 50', 'RSI rising', 'MACD histogram rising', 'Price within 12% of its 60-day low', 'Volume at least 0.9x usual']);
  });
});
