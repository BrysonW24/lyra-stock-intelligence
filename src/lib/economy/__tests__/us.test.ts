/** US figures from the Bureau of Labor Statistics. The answers are in its own shape; every value is made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

type Point = [year: number, month: string, value: string];
const line = (seriesID: string, points: Point[]) => ({ seriesID, data: points.map(([year, period, value]) => ({ year: String(year), period, value, footnotes: [{}] })) });
const answer = (...series: ReturnType<typeof line>[]) => ({ status: 'REQUEST_SUCCEEDED', message: [], Results: { series } });
const PRICES: Point[] = [[2026, 'M11', '103'], [2026, 'M10', '102'], [2026, 'M09', '110'], [2025, 'M13', '999'], [2025, 'M11', '100'], [2025, 'M10', '-'], [2025, 'M09', '100']];
const JOBLESS: Point[] = [[2026, 'M11', '4.4'], [2026, 'M10', '4.2']];

let us: typeof import('../us');
beforeEach(async () => {
  vi.resetModules();
  us = await import('../us');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('usFiguresFrom', () => {
  it('gives prices over a year, and unemployment as published', () => {
    const [cpi, jobless, ...rest] = us.usFiguresFrom(answer(line('CUUR0000SA0', PRICES), line('LNS14000000', JOBLESS)));
    expect(rest).toEqual([]);
    expect(cpi).toMatchObject({ id: 'usCpi', agency: 'BLS', period: '2026-11', value: expect.closeTo(3, 6), previous: expect.closeTo(10, 6) });
    expect(jobless).toMatchObject({ id: 'usUnemployment', period: '2026-11', value: 4.4, previous: 4.2 });
  });

  it('fills in no month: one a year after an unpublished month has no figure, and a yearly average is not a month', () => {
    const [cpi] = us.usFiguresFrom(answer(line('CUUR0000SA0', PRICES)));
    expect(cpi!.history.map(({ period }) => period)).toEqual(['2026-09', '2026-11']);
  });

  it('leaves the figure out when the newest month has none, so an older one never passes for it', () => {
    expect(us.usFiguresFrom(answer(line('CUUR0000SA0', PRICES.slice(1))))).toEqual([]);
  });

  it('refuses an answer that says it failed', () => {
    expect(() => us.usFiguresFrom({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold'], Results: {} })).toThrow();
  });
});

describe('getUsFigures', () => {
  it('asks once for every series, ten years at most, with the day in Washington', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-01T02:00:00Z') });
    const fetched = vi.fn().mockImplementation(async () => Response.json(answer(line('LNS14000000', JOBLESS))));
    vi.stubGlobal('fetch', fetched);
    const read = await us.getUsFigures();
    expect(read.readOn).toBe('2026-12-31');
    expect(read.indicators.map(({ id }) => id)).toEqual(['usUnemployment']);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetched.mock.calls[0]![1].body))).toEqual({ seriesid: ['CUUR0000SA0', 'CUUR0000SA0L1E', 'LNS14000000'], startyear: '2017', endyear: '2026' });
  });

  it('gives nothing after a failed read, and does not ask again for six hours', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T00:00:00Z') });
    const fetched = vi.fn(async () => new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetched);
    expect(await us.getUsFigures()).toEqual({ indicators: [] });
    expect(await us.getUsFigures()).toEqual({ indicators: [] });
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-12-31T06:00:00Z'));
    await us.getUsFigures();
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});
