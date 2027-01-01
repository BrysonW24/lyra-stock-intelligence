/** The stock page prints a year twice: beside its chart and under How it is doing. Both start on one close. Made-up figures. */
import { beforeEach, expect, it, vi } from 'vitest';
import { measuredRange } from '@/lib/price-range';
import { doingOver } from '../how-it-is-doing';
import { closesBefore } from '../read-doing';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/lib/market/daily-closes', () => ({ readDailyCloses: read }));

const long = { dates: ['2025-12-30', '2025-12-31', '2026-01-02', '2026-06-30', '2026-12-31'], closes: [118, 120, 125, 110, 90], lastDayFinished: true };
/** What the engine's one-year read holds: it starts on 2 January. */
const given = { currency: 'USD', points: long.dates.slice(2).map((date, at) => ({ date, value: long.closes[at + 2]! })) };
beforeEach(() => { read.mockReset(); read.mockResolvedValue(long); });

it('brings the close a year back, so the chart and How it is doing print one change', async () => {
  const before = await closesBefore('AAA', given);
  expect(before).toEqual([{ date: '2025-12-31', value: 120 }]);
  const year = measuredRange({ ...given, points: [...before, ...given.points] }, '1Y');
  if (year.kind !== 'line') throw new Error('the year did not draw');
  expect(Math.round((year.points.at(-1)!.value / year.points[0]!.value - 1) * 100)).toBe(-25);
  expect(doingOver('1Y', 'AAA', long, '', null)?.figure).toBe('-25%');
});

it('brings nothing when the long read failed, or is in other shares after a split', async () => {
  read.mockResolvedValue(null);
  expect(await closesBefore('BBB', given)).toEqual([]);
  read.mockResolvedValue({ ...long, closes: long.closes.map((close) => close * 2) });
  expect(await closesBefore('CCC', given)).toEqual([]);
});

it('asks for nothing when the closes already reach back a year', async () => {
  expect(await closesBefore('DDD', { currency: 'USD', points: [{ date: '2025-12-31', value: 120 }, ...given.points] })).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});

it('starts a stock listed this year on its first close, and says so', () => {
  const young = { currency: 'USD', points: given.points.slice(1) };
  expect(measuredRange(young, '1Y')).toMatchObject({ kind: 'line', since: expect.stringMatching(/^30 June?$/) });
});
