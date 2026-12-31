/** One holding's own price against the price paid (portfolio-holding-v3.html): the line, the price paid, the marks and the words. */
import { describe, expect, it } from 'vitest';
import {
  holdingLineLabel,
  holdingLineMarks,
  holdingLineWords,
  holdingPriceLine,
  noHoldingLineWords,
  paidAgainst,
  paidAShare,
  paidKeyWords,
  type HoldingPriceLine,
} from '@/lib/holding-line';
import { planLevelGap } from '@/lib/holding-plans';
import type { IndexSeries } from '@/lib/portfolio-frame';
import type { ActionsBySymbol } from '@/lib/request-holding-actions';
import type { PortfolioHolding } from '@/types/scanner';

const held = (patch: Partial<PortfolioHolding> = {}): PortfolioHolding =>
  ({ symbol: 'NVDA', quantity: 10, averagePrice: 100, marketValue: 1500, currency: 'USD', purchaseDate: '2026-11-03', ...patch }) as PortfolioHolding;

const series = (rows: Array<[string, number]>): IndexSeries => ({ dates: rows.map(([day]) => day), closes: rows.map(([, close]) => close) });
const NVDA = series([['2026-11-02', 95], ['2026-11-03', 100], ['2026-11-10', 110], ['2026-11-17', 105], ['2026-12-01', 120], ['2026-12-23', 150]]);
/** Close to a figure, so a division is not failed on its last binary digit. */
const near = (values: number[]) => values.map((value) => Number(value.toFixed(6)));

const line: HoldingPriceLine = { days: ['2026-11-03', '2026-11-10', '2026-11-17', '2026-12-01', '2026-12-23'], prices: [100, 110, 105, 120, 150], open: false, late: null, bought: '2026-11-03' };

describe("a holding's own line", () => {
  it('starts on the day it was bought and is in the price of a share, not a percent', () => {
    const read = holdingPriceLine([held()], { NVDA }, 'Bought');
    expect(read.why).toBeNull();
    expect(read.line!.days).toEqual(['2026-11-03', '2026-11-10', '2026-11-17', '2026-12-01', '2026-12-23']);
    expect(near(read.line!.prices)).toEqual([100, 110, 105, 120, 150]);
    expect(read.line).toMatchObject({ open: false, late: null, bought: '2026-11-03' });
  });

  it('is the same line with no cost saved: only the price paid is missing', () => {
    const read = holdingPriceLine([held({ averagePrice: 0 })], { NVDA }, 'Bought');
    expect(near(read.line!.prices)).toEqual([100, 110, 105, 120, 150]);
    expect(paidAShare([held({ averagePrice: 0 })])).toBeNull();
  });

  it('says why there is none: no purchase date, prices not read, too few days', () => {
    expect(holdingPriceLine([held({ purchaseDate: null })], { NVDA }, 'Bought')).toEqual({ line: null, why: 'date' });
    expect(holdingPriceLine([held()], {}, 'Bought')).toEqual({ line: null, why: 'closes' });
    const three = series([['2026-11-03', 100], ['2026-11-10', 110], ['2026-12-23', 150]]);
    expect(holdingPriceLine([held()], { NVDA: three }, 'Bought')).toEqual({ line: null, why: 'new' });
  });

  it('still has a year with no purchase date', () => {
    const read = holdingPriceLine([held({ purchaseDate: null })], { NVDA }, '1Y');
    expect(read.why).toBeNull();
    expect(read.line!.prices.at(-1)).toBeCloseTo(150, 6);
  });
});

describe('the price paid', () => {
  it('is the average a share with buying fees, as the gain on the row is measured', () => {
    expect(paidAShare([held()])).toEqual({ price: 100, fees: false });
    expect(paidAShare([held({ brokerageFee: 10 })])).toEqual({ price: 101, fees: true });
  });

  it('is not given while a share split leaves the count in doubt', () => {
    expect(paidAShare([held({ splitCheck: 'pending' })])).toBeNull();
    expect(paidAShare([held({ splitUnclear: true })])).toBeNull();
  });

  it('is drawn where it is near the line, and named as off the chart where it would flatten it', () => {
    expect(paidAgainst([100, 150], 100)).toBe('on');
    expect(paidAgainst([100, 150], 20)).toBe('below');
    expect(paidAgainst([100, 150], 230)).toBe('above');
  });
});

describe('the marks on the line', () => {
  const actions = { NVDA: { currency: 'USD', splits: [], closes: {}, dividends: [{ exDate: '2026-12-01', amount: 0.5 }] } } as unknown as ActionsBySymbol;

  it('are the purchase on its day and each dividend on its ex-date', () => {
    expect(holdingLineMarks([held()], actions, line, 'Bought')).toEqual({ marks: [{ at: 0, kind: 'buy' }, { at: 3, kind: 'dividend' }], words: [] });
  });

  it('keeps the buy mark on the first figure when the purchase day was one nothing traded on', () => {
    // Saturday 31 October: the line since then starts on a later day's close, which is where the mark goes.
    expect(holdingLineMarks([held({ purchaseDate: '2026-10-31' })], null, line, 'Bought').marks).toEqual([{ at: 0, kind: 'buy' }]);
  });

  it('has no buy mark over a period that starts after the purchase', () => {
    expect(holdingLineMarks([held({ purchaseDate: '2026-10-31' })], null, line, '1M').marks).toEqual([]);
  });

  it('counts every dividend that has no room for a mark, over three years of them', () => {
    const start = Date.parse('2023-12-27');
    const days = Array.from({ length: 1093 }, (_, at) => new Date(start + at * 86_400_000).toISOString().slice(0, 10));
    const long: HoldingPriceLine = { days, prices: days.map((_, at) => 100 + at), open: false, late: null, bought: days[0]! };
    const paid = Array.from({ length: 13 }, (_, at) => ({ exDate: days[40 + at * 80]!, amount: 0.5 }));
    const { marks, words } = holdingLineMarks([held({ purchaseDate: days[0] })], { NVDA: { currency: 'USD', splits: [], closes: {}, dividends: paid } } as unknown as ActionsBySymbol, long, 'Bought');
    const shown = marks.filter(({ kind }) => kind === 'dividend').length;
    expect(shown).toBeLessThan(13);
    expect(words).toEqual([`${13 - shown} of 13 dividends have no mark, because another mark is too close.`]);
  });

  it('says why there is no dividend marked: not read, waiting on a split, or no purchase date', () => {
    expect(holdingLineMarks([held()], null, line, 'Bought').words).toEqual(['The dividends could not be read, so none is marked.']);
    expect(holdingLineMarks([held({ splitCheck: 'pending' })], actions, line, '1Y').words).toEqual(['Dividends are not marked until the share split is checked.']);
    expect(holdingLineMarks([held({ purchaseDate: null })], actions, line, '1Y')).toEqual({ marks: [], words: ['Dividends are not marked, because no purchase date is saved.'] });
    // A company that paid nothing over the line has nothing left out.
    const none = { NVDA: { currency: 'USD', splits: [], closes: {}, dividends: [] } } as unknown as ActionsBySymbol;
    expect(holdingLineMarks([held()], none, line, 'Bought').words).toEqual([]);
    expect(holdingLineMarks([held({ purchaseDate: null })], none, line, '1Y').words).toEqual([]);
  });
});

describe('the words with the line', () => {
  it('say the period and the day it runs to, a sentence to a line', () => {
    expect(holdingLineWords(line, 'Bought', { text: 'US$100.00', where: 'on' })).toEqual(['Since you bought, to Wed 23 Dec.']);
    expect(holdingLineWords({ ...line, open: true }, '1M', null)).toEqual(['Over 1 month, to Wed 23 Dec so far.']);
  });

  it('say where a line that starts late starts, and where a price paid off the chart lies', () => {
    expect(holdingLineWords({ ...line, late: 'bought' }, '1Y', { text: 'US$20.00', where: 'below' })).toEqual([
      'Over 1 year, to Wed 23 Dec.',
      'The line starts on Tue 3 Nov, the day you bought.',
      'The price you paid, US$20.00, is below this chart.',
    ]);
  });

  it('never calls a Monday the day of a purchase saved on the Saturday before it', () => {
    // A Friday trade in New York, seen from Sydney. 31 Oct 2026 is a Saturday, and 2 Nov is the first close after it.
    const read = holdingPriceLine([held({ purchaseDate: '2026-10-31' })], { NVDA: series([['2025-12-01', 60], ...NVDA.dates.map((day, at): [string, number] => [day, NVDA.closes[at]!])]) }, '1Y').line!;
    expect(read).toMatchObject({ late: 'bought', bought: '2026-10-31' });
    expect(read.days[0]).not.toBe('2026-10-31');
    const words = holdingLineWords(read, '1Y', null);
    expect(words[1]).not.toContain('the day you bought');
    expect(words[1]).toContain('you bought on Sat 31 Oct.');
    expect(holdingLineWords({ ...line, late: 'bought', bought: '2026-10-31' }, '1Y', null, true)[1]).toBe('The line starts on Tue 3 Nov, the first price after it was bought on Sat 31 Oct.');
  });

  it('give a screen reader both ends, the dashed line and the marks', () => {
    const marks = [{ at: 0, kind: 'buy' as const }, { at: 3, kind: 'dividend' as const }];
    expect(holdingLineLabel('NVDA', 'USD', line, 'Bought', 'US$100.00', marks)).toBe(
      'NVDA since you bought, from US$100.00 on 3 Nov 2026 to US$150.00 on 23 Dec 2026; the dashed line is the price you paid, US$100.00; marks for 1 purchase, 1 dividend',
    );
    expect(holdingLineLabel('NVDA', 'USD', line, '1Y', null, [])).toBe('NVDA over 1 year, from US$100.00 on 3 Nov 2026 to US$150.00 on 23 Dec 2026');
  });

  it("never say you on Look around's sample, which is nobody's own holding", () => {
    const said = [
      ...holdingLineWords({ ...line, late: 'bought' }, 'Bought', { text: 'US$20.00', where: 'below' }, true),
      holdingLineLabel('NVDA', 'USD', line, 'Bought', 'US$100.00', [], true),
      paidKeyWords('US$100.00', true),
      ...(['date', 'checking', 'split', 'early', 'closes'] as const).flatMap((why) => noHoldingLineWords(why, 'Bought', true)),
    ];
    expect(said.join(' ')).not.toMatch(/\b[Yy]ou(r|rs)?\b/);
    expect(said[0]).toBe('Since it was bought, to Wed 23 Dec.');
    expect(said).toContain('Price paid, US$100.00');
    expect(paidKeyWords('US$100.00')).toBe('Price you paid, US$100.00');
  });

  it('say why there is no line, and never that there is one', () => {
    expect(noHoldingLineWords('date', 'Bought')[0]).toBe('No purchase date is saved for this holding.');
    expect(noHoldingLineWords('closes', '1Y')).toEqual(['The daily prices could not be read just now.', 'So no line is drawn.']);
    expect(noHoldingLineWords('new', '1W')).toEqual(['There are too few days of prices for a line over this period.']);
    expect(noHoldingLineWords('new', 'Bought')[0]).toBe('Bought too recently for a line.');
  });
});

describe("how far the price is from a plan's level", () => {
  const plan = { symbol: 'NVDA', reason: '', level: 110, reviewDate: null };
  const history = { splits: [] };

  it('gives the distance and the side, with both prices for the ends of the bar', () => {
    expect(planLevelGap(plan, 182.4, 'USD', '2026-12-23', history)).toEqual({
      level: 110,
      price: 182.4,
      adjusted: false,
      head: 'Now, above your level by',
      figure: 'US$72.40',
      levelText: 'US$110 level',
      nowText: 'US$182.40 now',
      label: 'NVDA at US$182.40 is US$72.40 above your level of US$110',
    });
    expect(planLevelGap(plan, 95, 'USD', '2026-12-23', history)).toMatchObject({ head: 'Now, below your level by', figure: 'US$15.00' });
    expect(planLevelGap(plan, 110, 'USD', '2026-12-23', history)).toMatchObject({ head: 'Now, at your level', figure: '' });
  });

  it('is not given for a range, with no price, with no level, or before the level is checked across splits', () => {
    expect(planLevelGap({ ...plan, levelTo: 120 }, 182.4, 'USD', '2026-12-23', history)).toBeNull();
    expect(planLevelGap(plan, Number.NaN, 'USD', '2026-12-23', history)).toBeNull();
    expect(planLevelGap({ ...plan, level: null }, 182.4, 'USD', '2026-12-23', history)).toBeNull();
    expect(planLevelGap(undefined, 182.4, 'USD', '2026-12-23', history)).toBeNull();
    // Undefined is a split history still being read.
    expect(planLevelGap(plan, 182.4, 'USD', '2026-12-23', undefined)).toBeNull();
  });
});
