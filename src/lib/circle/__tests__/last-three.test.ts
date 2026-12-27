/** How the setups an earlier morning read named have done: which closes it is measured between, and when it says nothing. */
import { describe, expect, it } from 'vitest';

import type { DailyBars } from '@/lib/world/compute';
import { lastThree, setupKey } from '../last-three';

/** 8am in Sydney on these days is 4pm in New York the day before: the bell. */
const eightAm = (sydneyDay: string) => Date.parse(`${sydneyDay}T08:00:00+11:00`);
const bars = (closes: Record<string, number>): DailyBars => ({
  closes: Object.values(closes),
  times: Object.keys(closes).map((day) => Date.parse(`${day}T14:30:00Z`) / 1000),
  timezone: 'America/New_York',
  period: null,
});
const read = (sydneyDay: string, symbols: string[], more: string[] = []) => ({ created_at: new Date(eightAm(sydneyDay)).toISOString(), payload: { editionKeys: ['a story', ...symbols.map(setupKey), ...more] } });

const PRICES: Record<string, DailyBars> = {
  '^GSPC': bars({ '2026-12-14': 6000, '2026-12-15': 6100, '2026-12-16': 6200, '2026-12-17': 6231 }),
  AAA: bars({ '2026-12-15': 50, '2026-12-16': 100, '2026-12-17': 110 }),
  BBB: bars({ '2026-12-15': 50, '2026-12-16': 100, '2026-12-17': 90 }),
  CCC: bars({ '2026-12-15': 50, '2026-12-16': 100, '2026-12-17': 100 }),
};
const closes = (prices = PRICES) => async (symbol: string) => prices[symbol] ?? null;
const row = (s: { symbol: string; change: number | null; shown: string }) => [s.symbol, s.change === null ? null : +s.change.toFixed(1), s.shown];
const told = async (reads: Parameters<typeof lastThree>[0], now = eightAm('2026-12-18'), prices = PRICES, muted: string[] = []) => {
  const found = await lastThree(reads, now, closes(prices), (symbol) => !muted.includes(symbol));
  return found && { ...found, market: found.market === null ? null : +found.market.toFixed(1), shares: found.shares.map(row) };
};

describe('how the last three did', () => {
  it('starts at the first close after the message, so a rise before it is never counted, and tells the falls too', async () => {
    // The message of Wed 16 Dec went at Tuesday's bell. Each share doubled on the Wednesday, before anyone could have acted at a close.
    expect(await told([read('2026-12-16', ['AAA', 'BBB', 'CCC'])])).toEqual({
      shares: [['AAA', 10, '2026-12-16'], ['BBB', -10, '2026-12-16'], ['CCC', 0, '2026-12-16']],
      market: 0.5,
      key: 'did/2026-12-17',
    });
  });

  it('says nothing the morning after, when there is one close and nothing to measure it against', async () => {
    expect(await told([read('2026-12-17', ['AAA'])])).toBeNull();
  });

  it('takes the newest three that have a later close, from more than one morning when it must, and then gives no figure for the market', async () => {
    const reads = [read('2026-12-18', ['DDD']), read('2026-12-17', ['EEE']), read('2026-12-16', ['BBB']), read('2026-12-15', ['AAA', 'CCC', 'DDD'])];
    expect(await told(reads)).toEqual({ shares: [['BBB', -10, '2026-12-16'], ['AAA', 120, '2026-12-15'], ['CCC', 100, '2026-12-15']], market: null, key: 'did/2026-12-17' });
  });

  it('tells a share named on two mornings once, from the later one', async () => {
    expect((await told([read('2026-12-16', ['AAA']), read('2026-12-15', ['AAA', 'BBB'])]))?.shares).toEqual([['AAA', 10, '2026-12-16'], ['BBB', 80, '2026-12-15']]);
  });

  it('compares with the market when two mornings lead to the same first close', async () => {
    // Nothing trades between Saturday's message and Sunday's.
    const prices = Object.fromEntries(Object.entries(PRICES).map(([symbol]) => [symbol, bars({ '2026-12-18': 100, '2026-12-21': 100, '2026-12-22': 110 })]));
    expect(await told([read('2026-12-20', ['AAA']), read('2026-12-19', ['BBB'])], eightAm('2026-12-23'), prices)).toMatchObject({ market: 10, shares: [['AAA', 10, '2026-12-20'], ['BBB', 10, '2026-12-19']] });
  });

  it('tells one result once, so a weekend does not repeat it', async () => {
    expect(await told([read('2026-12-18', ['CCC'], ['did/2026-12-17']), read('2026-12-16', ['AAA'])])).toBeNull();
  });

  it('counts no day that is still trading', async () => {
    const before = Date.parse('2026-12-17T20:30:00Z');
    expect(await told([read('2026-12-16', ['AAA'])], before)).toBeNull();
    expect(await told([read('2026-12-16', ['AAA'])], before + 30 * 60_000)).not.toBeNull();
  });

  it('keeps the place of a share with no price, and never puts the next one named there instead', async () => {
    const { AAA, CCC, DDD, '^GSPC': market } = PRICES;
    const some = { AAA: AAA!, CCC: CCC!, DDD: DDD!, '^GSPC': market! };
    const reads = [read('2026-12-16', ['AAA', 'BBB', 'CCC', 'DDD'])];
    expect(await told(reads, undefined, some)).toMatchObject({ market: 0.5, shares: [['AAA', 10, '2026-12-16'], ['BBB', null, '2026-12-16'], ['CCC', 0, '2026-12-16']] });
    // It traded at the first close and not at the latest, as one that stopped trading.
    const stopped = { ...some, BBB: bars({ '2026-12-16': 100 }) };
    expect((await told(reads, undefined, stopped))?.shares[1]).toEqual(['BBB', null, '2026-12-16']);
  });

  it('still names all three when none has a price, with nothing for the market', async () => {
    const market = { '^GSPC': PRICES['^GSPC']! };
    expect(await told([read('2026-12-16', ['AAA', 'BBB', 'CCC'])], undefined, market)).toEqual({
      shares: [['AAA', null, '2026-12-16'], ['BBB', null, '2026-12-16'], ['CCC', null, '2026-12-16']],
      market: null,
      key: 'did/2026-12-17',
    });
    const failed = await lastThree([read('2026-12-16', ['AAA'])], eightAm('2026-12-18'), async (symbol) => { if (symbol === 'AAA') throw new Error('source down'); return closes(PRICES)(symbol); });
    expect(failed?.shares).toEqual([{ symbol: 'AAA', shown: '2026-12-16', change: null }]);
  });

  it('waits for the next morning when the market’s own closes could not be read', async () => {
    expect(await told([read('2026-12-16', ['AAA'])], undefined, { AAA: PRICES.AAA! })).toBeNull();
  });

  it('leaves out a share the reader has since muted', async () => {
    expect((await told([read('2026-12-16', ['AAA', 'BBB', 'CCC'])], undefined, undefined, ['BBB']))?.shares.map(([symbol]) => symbol)).toEqual(['AAA', 'CCC']);
  });

  it('asks for no price when no message has named a setup', async () => {
    let asked = 0;
    expect(await lastThree([read('2026-12-16', [])], eightAm('2026-12-18'), async () => { asked += 1; return null; })).toBeNull();
    expect(asked).toBe(0);
  });
});
