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
const rounded = (found: Awaited<ReturnType<typeof lastThree>>) => found && { ...found, market: +found.market.toFixed(1), shares: found.shares.map((s) => [s.symbol, +s.change.toFixed(1)]) };

describe('how the last three did', () => {
  it('starts at the first close after the message, so a rise before it is never counted, and tells the falls too', async () => {
    // The message of Wed 16 Dec went at Tuesday's bell. Each share doubled on the Wednesday, before anyone could have acted at a close.
    const found = await lastThree([read('2026-12-16', ['AAA', 'BBB', 'CCC'])], eightAm('2026-12-18'), closes());
    expect(rounded(found)).toEqual({ shares: [['AAA', 10], ['BBB', -10], ['CCC', 0]], market: 0.5, key: 'did/2026-12-17' });
  });

  it('says nothing the morning after, when there is one close and nothing to measure it against', async () => {
    expect(await lastThree([read('2026-12-17', ['AAA'])], eightAm('2026-12-18'), closes())).toBeNull();
  });

  it('takes the newest message that has a later close', async () => {
    const found = await lastThree([read('2026-12-18', ['CCC']), read('2026-12-17', ['BBB']), read('2026-12-16', ['AAA']), read('2026-12-15', ['CCC'])], eightAm('2026-12-18'), closes());
    expect(found?.shares.map((s) => s.symbol)).toEqual(['AAA']);
  });

  it('tells one result once, so a weekend does not repeat it', async () => {
    const reads = [read('2026-12-18', ['CCC'], ['did/2026-12-17']), read('2026-12-16', ['AAA'])];
    expect(await lastThree(reads, eightAm('2026-12-19') - 3_600_000, closes())).toBeNull();
  });

  it('counts no day that is still trading', async () => {
    const before = Date.parse('2026-12-17T20:30:00Z');
    expect(await lastThree([read('2026-12-16', ['AAA'])], before, closes())).toBeNull();
    expect(await lastThree([read('2026-12-16', ['AAA'])], before + 30 * 60_000, closes())).not.toBeNull();
  });

  it.each(['BBB', '^GSPC'])('says nothing at all when %s could not be priced: never two of the three, and never without the market', async (missing) => {
    const rest = Object.fromEntries(Object.entries(PRICES).filter(([symbol]) => symbol !== missing));
    expect(await lastThree([read('2026-12-16', ['AAA', 'BBB', 'CCC'])], eightAm('2026-12-18'), closes(rest))).toBeNull();
  });

  it('asks for no price when no message has named a setup', async () => {
    let asked = 0;
    expect(await lastThree([read('2026-12-16', [])], eightAm('2026-12-18'), async () => { asked += 1; return null; })).toBeNull();
    expect(asked).toBe(0);
  });
});
