/** The source can send the open day twice: its bar, then its latest trade as a bar of its own. That is one day, at its later price. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexSeries } from '@/lib/market/index-series';
import { readDailyCloses } from '@/lib/market/daily-closes';
import { latestMove } from '@/lib/portfolio-lines';

const LINES = [
  { place: 'New York', zone: 'America/New_York', stock: 'TWICE', index: '^GSPC', stamps: ['2026-12-29T14:30:00Z', '2026-12-30T14:30:00Z', '2026-12-30T19:12:00Z'] },
  // A Sydney session is two days in UTC, so the day is read on the exchange's own clock.
  { place: 'Sydney', zone: 'Australia/Sydney', stock: 'TWICE.AX', index: '^AXJO', stamps: ['2026-12-28T23:00:00Z', '2026-12-29T23:00:00Z', '2026-12-30T03:12:00Z'] },
];
const reply = (zone: string, stamps: string[]) => async () => Response.json({
  chart: { result: [{ timestamp: stamps.map((stamp) => Date.parse(stamp) / 1000), meta: { exchangeTimezoneName: zone }, indicators: { quote: [{ close: [100, 103, 104] }] } }] },
});
const DAYS = ['2026-12-29', '2026-12-30'];

afterEach(() => vi.unstubAllGlobals());

describe.each(LINES)('a day sent twice, $place', ({ zone, stock, index, stamps }) => {
  it("is one close of a holding's, and its move is from the day before", async () => {
    const series = await readDailyCloses(stock, '1y', reply(zone, stamps), () => Date.parse('2026-12-30T20:00:00Z'));
    expect(series).toMatchObject({ dates: DAYS, closes: [100, 104] });
    expect(latestMove(series)!.changePct).toBeCloseTo(4, 9);
  });

  it("is one close of the index's", async () => {
    vi.stubGlobal('fetch', reply(zone, stamps));
    expect(await indexSeries(index)).toEqual({ dates: DAYS, closes: [100, 104] });
  });
});
