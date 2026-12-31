/** US figures from the Bureau of Labor Statistics. The answers are in its own shape; every value is made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Read = () => Promise<unknown>;
const next = vi.hoisted(() => ({ cache: (read: () => Promise<unknown>) => read }));
vi.mock('next/cache', () => ({ unstable_cache: (read: Read) => () => next.cache(read)() }));

/** As Next keeps it: a day old, the old answer comes back at once, the new read runs behind it, and a failure is hidden. */
function asNextKeepsIt() {
  let held: { answer: unknown; at: number } | null = null;
  const behind: Promise<void>[] = [];
  next.cache = (read) => async () => {
    const fresh = async () => { held = { answer: await read(), at: Date.now() }; };
    if (!held) await fresh();
    else if (Date.now() - held.at >= 86_400_000) {
      const old = held.answer;
      behind.push(fresh().catch(() => {}));
      return old;
    }
    return held!.answer;
  };
  return () => Promise.all(behind.splice(0));
}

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
  next.cache = (read) => read;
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

  it('keeps the Bureau\u2019s own mark, on a year\u2019s change too, and takes no other footnote for one', () => {
    const marked = (seriesID: string, rows: [year: string, period: string, value: string, footnotes?: unknown][]) => ({ seriesID, data: rows.map(([year, period, value, footnotes]) => ({ year, period, value, footnotes })) });
    const figures = us.usFiguresFrom({ status: 'REQUEST_SUCCEEDED', Results: { series: [
      marked('CUUR0000SA0', [['2026', 'M11', '103', [{ code: 'P', text: 'Preliminary.' }]], ['2026', 'M10', '102', [{ code: 'X', text: 'A made-up note about how it was collected.' }]], ['2025', 'M11', '100'], ['2025', 'M10', '100', [{}]]]),
      marked('CUUR0000SA0L1E', [['2026', 'M11', '104'], ['2025', 'M11', '100', [{ code: 'P', text: 'Preliminary.' }]]]),
      marked('LNS14000000', [['2026', 'M11', '4.4', [{ code: 'R', text: 'Revised.' }]]]),
    ] } });
    expect(figures.map(({ id, status }) => [id, status])).toEqual([['usCpi', 'preliminary'], ['usCoreCpi', 'preliminary'], ['usUnemployment', 'revised']]);
    expect(figures[0]!.history.map(({ status }) => status)).toEqual([undefined, 'preliminary']);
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

  it('gives the last figures read, marked kept with their day, when the Bureau does not answer', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T15:00:00Z') });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer(line('LNS14000000', JOBLESS)))));
    expect((await us.getUsFigures()).indicators[0]!.provenance).toBe('live');
    vi.setSystemTime(new Date('2026-12-22T15:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    const read = await us.getUsFigures();
    expect(read.readOn).toBe('2026-12-20');
    expect(read.indicators).toEqual([expect.objectContaining({ id: 'usUnemployment', value: 4.4, period: '2026-11', provenance: 'kept', kept: { readAt: '2026-12-20T15:00:00.000Z' } })]);
  });

  it('stops calling the day\u2019s answer new once a read behind it has failed, and says new again after the next good one', async () => {
    const settled = asNextKeepsIt();
    vi.useFakeTimers({ now: new Date('2026-12-20T15:00:00Z') });
    const good = async () => Response.json(answer(line('LNS14000000', JOBLESS)));
    const fetched = vi.fn(good);
    vi.stubGlobal('fetch', fetched);
    const visit = async () => {
      const { readOn, indicators } = await us.getUsFigures();
      await settled();
      return [readOn, indicators[0]!.provenance];
    };
    expect(await visit()).toEqual(['2026-12-20', 'live']);
    vi.setSystemTime(new Date('2026-12-21T16:00:00Z'));
    fetched.mockImplementation(async () => new Response('', { status: 503 }));
    // This visit gets the answer held, and the ask behind it fails. The next one must say so.
    expect((await visit())[0]).toBe('2026-12-20');
    expect(await visit()).toEqual(['2026-12-20', 'kept']);
    expect(fetched).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date('2026-12-21T23:00:00Z'));
    fetched.mockImplementation(good);
    expect(await visit()).toEqual(['2026-12-20', 'kept']);
    expect(await visit()).toEqual(['2026-12-21', 'live']);
  });

  it('keeps the newer figures when a reply stops at an earlier month', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T15:00:00Z') });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer(line('LNS14000000', JOBLESS)))));
    await us.getUsFigures();
    vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer(line('LNS14000000', JOBLESS.slice(1))))));
    await us.getUsFigures();
    expect((await us.keptUsFigures(Date.now())).indicators[0]).toMatchObject({ value: 4.4, period: '2026-11' });
  });

  it('writes over nothing when the kept copy could not be read', async () => {
    const cache = await import('@/lib/cache');
    const saved = vi.spyOn(cache, 'cacheSet');
    const unread = vi.spyOn(cache, 'cacheGetOrThrow').mockRejectedValue(new Error('away'));
    try {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer(line('LNS14000000', JOBLESS)))));
      expect((await us.getUsFigures()).indicators).toHaveLength(1);
      expect(saved).not.toHaveBeenCalled();
    } finally {
      saved.mockRestore();
      unread.mockRestore();
    }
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
