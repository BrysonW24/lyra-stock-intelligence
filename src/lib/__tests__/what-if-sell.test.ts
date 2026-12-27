/**
 * holding-what-if-sell-v3.html: the sums behind "What if you sold some?". The drawing's own example is the fixture:
 * 208 CBA.AX at A$158.20, paid A$129.67 a share on 9 Feb 2026, in a book of A$86,400.
 */
import { describe, expect, it } from 'vitest';
import {
  NO_SHARE_LINE, drawnLevels, levelRows, levelsLabel, oneShareAfter, oneShareWords, priceLevels, sellSum, sellWords, taxDate,
} from '@/lib/what-if-sell';
import type { PortfolioHolding } from '@/types/scanner';

const lot = (patch: Record<string, unknown> = {}) =>
  ({
    id: 'lot-CBA.AX', symbol: 'CBA.AX', quantity: 208, averagePrice: 129.67, currentPrice: 158.2, marketValue: 208 * 158.2,
    portfolioWeight: 38, currency: 'AUD', purchaseDate: '2026-02-09', ...patch,
  }) as unknown as PortfolioHolding;
const cba = lot();
/** The rest of the drawing's A$86,400. */
const bhp = { id: 'lot-BHP.AX', symbol: 'BHP.AX', quantity: 100, averagePrice: 400, currentPrice: 534.944, marketValue: 53494.4, currency: 'AUD' } as unknown as PortfolioHolding;
const nvda = { id: 'lot-NVDA', symbol: 'NVDA', quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, currency: 'USD' } as unknown as PortfolioHolding;
const sumOf = (holding: PortfolioHolding, part: 10 | 20 | 50 = 20) => {
  const { sum } = sellSum(holding, part);
  if (!sum) throw new Error('no sum');
  return sum;
};

/** Every weekday from 24 Dec 2025 to 23 Dec 2026: a steady rise to a high on 11 Nov, then an easing. */
const year = () => {
  const dates: string[] = [];
  const closes: number[] = [];
  let place = 0;
  for (let at = Date.parse('2025-12-24T00:00:00Z'); at <= Date.parse('2026-12-23T00:00:00Z'); at += 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 === 0) continue;
    dates.push(day.toISOString().slice(0, 10));
    closes.push(Math.round((120 + place * 0.2 - (place > 230 ? (place - 230) * 0.45 : 0)) * 100) / 100);
    place += 1;
  }
  return { dates, closes };
};

describe('the sale of a part of a holding', () => {
  it('sells whole shares of a holding of whole shares, at the price its row shows', () => {
    expect([10, 20, 50].map((part) => sumOf(cba, part as 10 | 20 | 50).shares)).toEqual([21, 42, 104]);
    const sum = sumOf(cba);
    expect(sum.price).toBe(158.2);
    expect(sum.freed).toBeCloseTo(6644.4, 6);
    expect(sum.gain).toBeCloseTo(1198.26, 6);
  });

  it('says it in the drawing’s words and figures', () => {
    expect(sellWords(cba, sumOf(cba))).toEqual({
      shares: '42 of your shares, at A$158.20',
      tiles: [{ label: 'Freed', figure: 'A$6,644' }, { label: 'Gain, before tax', figure: 'A$1,198' }],
    });
  });

  it('never sells less than one share of a holding of whole shares, and sells a part of a part share', () => {
    expect(sumOf(lot({ quantity: 2, marketValue: 316.4 }), 10).shares).toBe(1);
    expect(sumOf(lot({ quantity: 3.5, marketValue: 553.7 })).shares).toBeCloseTo(0.7, 9);
  });

  it('counts the buying fee in what a share cost, as the holding’s own gain does', () => {
    expect(sumOf(lot({ brokerageFee: 20.8 })).gain).toBeCloseTo(1194.06, 6);
  });

  it('names a loss a loss, with no minus sign', () => {
    const under = lot({ averagePrice: 170 });
    expect(sellWords(under, sumOf(under)).tiles[1]).toEqual({ label: 'Loss, before tax', figure: 'A$496' });
  });

  it('gives no gain where no cost is saved, and still says what is freed', () => {
    const bare = lot({ averagePrice: 0 });
    expect(sumOf(bare).gain).toBeNull();
    expect(sellWords(bare, sumOf(bare)).tiles).toEqual([{ label: 'Freed', figure: 'A$6,644' }, { label: 'Gain', figure: 'Not known' }]);
  });

  it('works nothing out with no price, or with a share count a split left in doubt', () => {
    expect(sellSum(lot({ currentPrice: Number.NaN, marketValue: Number.NaN }), 20)).toEqual({ sum: null, why: 'price' });
    expect(sellSum(lot({ splitCheck: 'pending' }), 20)).toEqual({ sum: null, why: 'split' });
    expect(sellSum(lot({ splitUnclear: true }), 20)).toEqual({ sum: null, why: 'split' });
  });
});

describe('the tax date', () => {
  it('says when 12 months are held and how far off that is', () => {
    const tax = taxDate('2026-02-09', '2026-12-23')!;
    expect(tax.words).toBe('12 months held on Tue 9 Feb 2027, 48 days away.');
    expect([tax.from, tax.to]).toEqual(['9 Feb 2026', '9 Feb 2027']);
    expect(tax.share).toBeCloseTo(317 / 365, 9);
    expect(tax.label).toBe('Bought 9 Feb 2026, 12 months held on 9 Feb 2027, 317 of 365 days gone');
  });

  it('has words for the day before, the day itself and after it', () => {
    expect(taxDate('2025-12-24', '2026-12-23')!.words).toBe('12 months held on Thu 24 Dec 2026, 1 day away.');
    expect(taxDate('2025-12-23', '2026-12-23')!.words).toBe('The 12 month date is today, Wed 23 Dec 2026.');
    const past = taxDate('2025-02-09', '2026-12-23')!;
    expect(past.words).toBe('12 months were held on Mon 9 Feb 2026.');
    expect(past.share).toBe(1);
    expect(past.label).toBe('Bought 9 Feb 2025, 12 months held on 9 Feb 2026');
  });

  it('states the rule in the words that stay true on both sides of 1 July 2027, and never promises a discount', () => {
    expect(taxDate('2026-02-09', '2026-12-23')!.rule).toEqual([
      'After 12 months, the 50% capital gains tax discount can apply to gain made before 1 July 2027.',
      'Gain made from 1 July 2027 gets no discount: the cost is adjusted for inflation instead.',
    ]);
    expect(taxDate('2027-07-02', '2027-08-01')!.rule).toEqual([
      'Shares bought from 1 July 2027 get no 50% capital gains tax discount.',
      'After 12 months, their cost is adjusted for inflation instead.',
    ]);
  });

  it('is never guessed: no purchase day, or one after today, gives none', () => {
    expect(taxDate(null, '2026-12-23')).toBeNull();
    expect(taxDate(undefined, '2026-12-23')).toBeNull();
    expect(taxDate('2027-01-01', '2026-12-23')).toBeNull();
  });
});

describe('the name’s share of the shares held, now and after', () => {
  const book = { holdings: [cba, bhp], base: 'AUD' as const, audPerUsd: null };

  it('is the trade check’s own sum: the freed money leaves the shares held', () => {
    const share = oneShareAfter(cba, sumOf(cba), book, { pct: 25, own: true }, '2026-12-23')!;
    // 32,905.60 of 86,400.00 now. After: 26,261.20 of the 79,755.60 still in shares.
    expect(share.now).toBeCloseTo(38.085, 3);
    expect(share.after).toBeCloseTo(32.927, 3);
    expect(share.scale).toBe(50);
    expect(share.converted).toBe(false);
    expect(oneShareWords('CBA.AX', share)).toEqual({
      now: '38% · limit 25%',
      after: '33% · limit 25%',
      key: 'Your limit',
      nowLabel: 'CBA.AX is 38% of the shares you hold now, against a limit of 25%',
      afterLabel: 'CBA.AX would be 33% of the shares you hold after the sale, against a limit of 25%',
      lines: ['BHP.AX would be your largest holding at 67%.', 'These percentages exclude cash, including the sale proceeds.'],
    });
  });

  it('keeps the selected weight and names the new largest using only the shares left', () => {
    const msft = lot({ symbol: 'MSFT', quantity: 10, currentPrice: 466.63, marketValue: 4666.30, currency: 'USD' });
    const amd = lot({ symbol: 'AMD', quantity: 5, currentPrice: 481.10, marketValue: 2405.50, currency: 'USD' });
    const sum = sumOf(msft, 50);
    const book = { holdings: [msft, amd], base: 'USD' as const, audPerUsd: null };
    const share = oneShareAfter(msft, sum, book, { pct: 20, own: false }, '2026-12-27')!;
    expect(sum.freed).toBeCloseTo(2333.15);
    expect(share.now).toBeCloseTo(4666.30 / 7071.80 * 100);
    expect(share.after).toBeCloseTo(2333.15 / 4738.65 * 100);
    expect(share.largestAfter?.symbol).toBe('AMD');
    expect(share.largestAfter?.pct).toBeCloseTo(2405.50 / 4738.65 * 100);
    expect(4738.65 + sum.freed).toBeCloseTo(msft.marketValue + amd.marketValue);
    expect(msft.quantity).toBe(10);
  });

  it('combines lots by name in one currency and does not pick a winner on a tie', () => {
    const shareIn = (holdings: PortfolioHolding[]) => oneShareAfter(nvda, sumOf(nvda, 50),
      { holdings: [nvda, ...holdings], base: 'USD', audPerUsd: 1.5 }, { pct: 25, own: true }, '2026-12-27');
    const first = lot({ id: 'first', quantity: 5, currentPrice: 150, marketValue: 750 });
    const second = lot({ id: 'second', quantity: 4, currentPrice: 150, marketValue: 600 });
    const third = lot({ symbol: 'AMD', currency: 'USD', quantity: 4, currentPrice: 200, marketValue: 800 });
    // US$750 NVDA, A$1,350 = US$900 CBA.AX, US$800 AMD.
    const result = shareIn([first, second, third])!;
    expect(result.largestAfter?.symbol).toBe('CBA.AX');
    expect(result.largestAfter?.pct).toBeCloseTo(900 / 2450 * 100);
    expect(shareIn([first])?.largestAfter?.symbol).toBe('NVDA');
    expect(shareIn([first, { ...second, quantity: 2.5, marketValue: 375 }])?.largestAfter).toEqual({ symbol: null, pct: 50 });
    expect(shareIn([{ ...first, splitUnclear: true }])).toBeNull();
  });

  it('says whose limit is drawn when the reader set none', () => {
    const share = oneShareAfter(cba, sumOf(cba), book, { pct: 20, own: false }, '2026-12-23')!;
    const words = oneShareWords('CBA.AX', share);
    expect(words.key).toBe('Lyra’s usual limit');
    expect(words.lines).toEqual(['BHP.AX would be your largest holding at 67%.', 'These percentages exclude cash, including the sale proceeds.', 'Lyra has no limit of yours here, so its usual 20% is drawn.']);
  });

  it('widens the bars to hold a name past twice the limit', () => {
    const share = oneShareAfter(cba, sumOf(cba), { holdings: [cba, nvda], base: 'AUD', audPerUsd: 1.5 }, { pct: 20, own: false }, '2026-12-23')!;
    expect(share.now).toBeGreaterThan(90);
    expect(share.scale).toBe(share.now);
    expect(share.converted).toBe(true);
  });

  it('gives no share where a holding in another currency has no rate to count it by', () => {
    expect(oneShareAfter(cba, sumOf(cba), { holdings: [cba, nvda], base: 'AUD', audPerUsd: null }, { pct: 20, own: false }, '2026-12-23')).toBeNull();
    expect(NO_SHARE_LINE).toBe('One of your holdings has no checked price or exchange rate, so its share cannot be worked out.');
  });
});

describe('where the price has been over the year', () => {
  const levels = priceLevels(year())!;

  it('reads the year’s high and its day, and the 50-day line with how long the price has been on one side of it', () => {
    expect(levels.days[0]).toBe('2025-12-24');
    expect(levels.days[levels.days.length - 1]).toBe('2026-12-23');
    expect(levels.high).toEqual({ price: 166, day: '2026-11-11', times: 1 });
    expect(levels.line50!.price).toBeCloseTo(162.915, 6);
    expect(levels.line50).toMatchObject({ side: 'below', days: 18, more: false });
  });

  it('names each level in a row, the price the reader paid among them', () => {
    expect(levelRows(cba, levels, '2026-12-23')).toEqual([
      { name: 'A$166.00: its highest close in 12 months', second: 'Reached once, on 11 Nov' },
      { name: 'A$162.92: its 50-day line', second: 'Price has closed below it for 18 days' },
      { name: 'A$129.67: the price you paid', second: '9 Feb 2026' },
    ]);
    expect(drawnLevels(cba, levels)).toEqual({
      lines: [{ price: 166, name: 'High' }, { price: levels.line50!.price, name: '50-day' }, { price: 129.67, name: 'Paid' }],
      paidOff: false,
    });
  });

  it('gives the high its year once that is not this year', () => {
    expect(levelRows(cba, levels, '2027-01-27')[0]).toEqual({ name: 'A$166.00: its highest close in 12 months', second: 'Reached once, on 11 Nov 2026' });
  });

  it('leaves out a day still trading: it has no close yet', () => {
    const { dates, closes } = year();
    // Today's price so far is over the 50-day line and over every close of the year.
    const open = priceLevels({ dates: [...dates, '2026-12-24'], closes: [...closes, 170], lastDayFinished: false })!;
    expect(open).toEqual(levels);
    const shut = priceLevels({ dates: [...dates, '2026-12-24'], closes: [...closes, 170], lastDayFinished: true })!;
    expect(shut.high).toEqual({ price: 170, day: '2026-12-24', times: 1 });
    expect(shut.line50).toMatchObject({ side: 'above', days: 1 });
    // One finished close and one still going is not enough to draw.
    expect(priceLevels({ dates: ['2026-12-22', '2026-12-23'], closes: [1, 2], lastDayFinished: false })).toBeNull();
  });

  it('says what the chart shows for a screen reader', () => {
    expect(levelsLabel('CBA.AX', 'AUD', levels)).toBe(
      'CBA.AX daily closes over the last year, from A$120.00 on 24 Dec 2025 to A$158.50 on 23 Dec 2026; its highest close A$166.00 on 11 Nov 2026; its 50-day line A$162.92',
    );
  });

  it('leaves a price paid far from the year’s prices off the chart, and its row says so', () => {
    const cheap = lot({ averagePrice: 20, purchaseDate: null });
    expect(drawnLevels(cheap, levels)).toEqual({ lines: [{ price: 166, name: 'High' }, { price: levels.line50!.price, name: '50-day' }], paidOff: true });
    expect(levelRows(cheap, levels, '2026-12-23')[2]).toEqual({ name: 'A$20.00: the price you paid', second: 'No purchase day saved · off this chart' });
  });

  it('has no row for a price paid that was never saved', () => {
    expect(levelRows(lot({ averagePrice: 0 }), levels, '2026-12-23').map(({ name }) => name)).toEqual(['A$166.00: its highest close in 12 months', 'A$162.92: its 50-day line']);
  });

  it('gives no 50-day line from fewer than 50 closes, and no levels from fewer than two', () => {
    const { dates, closes } = year();
    const short = priceLevels({ dates: dates.slice(-30), closes: closes.slice(-30) })!;
    expect(short.line50).toBeNull();
    expect(levelRows(cba, short, '2026-12-23').map(({ name }) => name)).toEqual(['A$165.75: its highest close in 12 months', 'A$129.67: the price you paid']);
    expect(priceLevels({ dates: ['2026-12-23'], closes: [1] })).toBeNull();
    expect(priceLevels(null)).toBeNull();
    expect(priceLevels({ dates: ['2026-12-22', '2026-12-23'], closes: [1] })).toBeNull();
  });

  it('counts every day a high was reached, and says when the last close sits on the line', () => {
    const { dates } = year();
    const flat = priceLevels({ dates: dates.slice(-60), closes: dates.slice(-60).map(() => 100) })!;
    expect(flat.high).toEqual({ price: 100, day: '2026-12-23', times: 60 });
    expect(flat.line50).toEqual({ price: 100, side: 'on', days: 11, more: true });
    expect(levelRows(cba, flat, '2026-12-23').slice(0, 2)).toEqual([
      { name: 'A$100.00: its highest close in 12 months', second: 'Reached on 60 days, the last 23 Dec' },
      { name: 'A$100.00: its 50-day line', second: 'The last close was on it' },
    ]);
  });

  it('says "at least" when the price has been on one side for as long as a line can be worked out', () => {
    const { dates } = year();
    // 60 closes rising every day: above its own 50-day line on every day one can be worked out.
    const rising = priceLevels({ dates: dates.slice(-60), closes: dates.slice(-60).map((_, place) => 100 + place) })!;
    expect(rising.line50).toMatchObject({ side: 'above', days: 11, more: true });
    expect(levelRows(cba, rising, '2026-12-23')[1]!.second).toBe('Price has closed above it for at least 11 days');
  });
});
