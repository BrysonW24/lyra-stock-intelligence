/**
 * Twenty releases replayed through the real readers: 10 from the ABS, 6 from the RBA and 4 from the IMF. Each is read,
 * read again unchanged, then revised. The values, days and revisions are MADE UP. This proves the rule (an earlier view
 * gives what was held then, with its unit, period and source), not that any agency published these figures.
 * The three US series, which Lyra added later, go through the same steps after them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { MONTHLY_SERIES } from '@/lib/commodities';
import { resetHoldsForTests } from '@/lib/server-hold';
import { readMonthlyPrices, resetMonthlyPricesForTests } from '@/lib/world/monthly-prices';
import { absSeriesUrl, type FetchImpl } from '../abs';
import { rbaTableUrl } from '../rba';
import { economySeriesById } from '../series';
import { getEconomySnapshot } from '../snapshot';
import { getUsFigures, keptUsFigures } from '../us';

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

type Run = [period: string, value: number | null][];
interface Release {
  id: string;
  unit: string;
  /** When Lyra first read it, on the clock of the place named by the offset. */
  first: string;
  revised: string;
  before: Run;
  after: Run;
}

const HOUR = 3_600_000;
const JULY = '2026-07-29T11:31:00+10:00'; // Sydney in winter
const OCTOBER = '2026-10-28T11:31:00+11:00'; // Sydney in summer
const RELEASES: Release[] = [
  { id: 'cpi', unit: 'percent', first: JULY, revised: '2026-08-26T11:31:00+10:00', before: [['2026-05', 3.9], ['2026-06', 3.8]], after: [['2026-05', 3.9], ['2026-06', 3.7]] },
  { id: 'cpiTrimmed', unit: 'percent', first: OCTOBER, revised: '2026-11-25T11:31:00+11:00', before: [['2026-07', 3.4], ['2026-08', null], ['2026-09', 3.6]], after: [['2026-07', 3.4], ['2026-08', null], ['2026-09', 3.5]] },
  { id: 'unemployment', unit: 'percent', first: '2026-09-17T11:31:00+10:00', revised: '2026-10-15T11:31:00+11:00', before: [['2026-07', 4.5], ['2026-08', 4.6]], after: [['2026-07', 4.4], ['2026-08', 4.7], ['2026-09', 4.8]] },
  { id: 'underemployment', unit: 'percent', first: OCTOBER, revised: '2026-11-19T11:31:00+11:00', before: [['2026-08', 6.2], ['2026-09', 6.3]], after: [['2026-08', 6.2], ['2026-09', 6.4]] },
  { id: 'participation', unit: 'percent', first: OCTOBER, revised: '2026-11-19T11:31:00+11:00', before: [['2026-07', 66.9], ['2026-08', null], ['2026-09', 66.8]], after: [['2026-07', 66.9], ['2026-08', 67], ['2026-09', 66.8]] },
  { id: 'gdp', unit: 'percentChange', first: '2026-09-02T11:31:00+10:00', revised: '2026-12-02T11:31:00+11:00', before: [['2026-Q1', 0.3], ['2026-Q2', 0.4]], after: [['2026-Q1', 0.3], ['2026-Q2', 0.5], ['2026-Q3', 0.3]] },
  { id: 'gdpPerCapita', unit: 'percentChange', first: '2026-09-02T11:31:00+10:00', revised: '2026-12-02T11:31:00+11:00', before: [['2026-Q1', -0.1], ['2026-Q2', 0]], after: [['2026-Q1', -0.1], ['2026-Q2', 0.1], ['2026-Q3', -0.1]] },
  { id: 'productivity', unit: 'percentChange', first: '2026-09-02T11:31:00+10:00', revised: '2026-12-02T11:31:00+11:00', before: [['2025-Q4', 0.2], ['2026-Q1', null], ['2026-Q2', -0.6]], after: [['2025-Q4', 0.2], ['2026-Q1', null], ['2026-Q2', -0.4]] },
  { id: 'wages', unit: 'percent', first: '2026-08-12T11:31:00+10:00', revised: '2026-11-11T11:31:00+11:00', before: [['2026-Q1', 3.3], ['2026-Q2', 3.2]], after: [['2026-Q1', 3.3], ['2026-Q2', 3.1], ['2026-Q3', 3.5]] },
  { id: 'savingRatio', unit: 'percent', first: '2026-09-02T11:31:00+10:00', revised: '2026-12-02T11:31:00+11:00', before: [['2026-Q1', 6.4], ['2026-Q2', 6.5]], after: [['2026-Q1', 6.4], ['2026-Q2', 5.3], ['2026-Q3', 5.1]] },
  { id: 'cashRate', unit: 'percent', first: '2026-10-01T16:00:00+10:00', revised: '2026-11-02T16:00:00+11:00', before: [['2026-08', 4.35], ['2026-09', 4.36]], after: [['2026-08', 4.35], ['2026-09', 4.35], ['2026-10', 4.6]] },
  { id: 'bondYield10', unit: 'percent', first: OCTOBER, revised: '2026-11-20T16:00:00+11:00', before: [['2026-07', 4.9], ['2026-09', 5]], after: [['2026-07', 4.9], ['2026-09', 4.99]] },
  { id: 'homeLoanRate', unit: 'percent', first: OCTOBER, revised: '2026-11-20T16:00:00+11:00', before: [['2026-08', 8.7], ['2026-09', 8.8]], after: [['2026-08', 8.7], ['2026-09', 8.75]] },
  { id: 'creditGrowth', unit: 'yearChange', first: OCTOBER, revised: '2026-11-30T16:00:00+11:00', before: [['2026-08', 7.1], ['2026-09', 7.3]], after: [['2026-08', 7.2], ['2026-09', 7.4]] },
  // Read just after midnight in Sydney, when it is still the day before in UTC.
  { id: 'dollar', unit: 'usd', first: '2026-12-10T00:30:00+11:00', revised: '2026-12-11T00:30:00+11:00', before: [['2026-12-07', 0.651], ['2026-12-09', 0.653]], after: [['2026-12-07', 0.651], ['2026-12-09', 0.652], ['2026-12-10', 0.66]] },
  { id: 'currentAccount', unit: 'percent', first: '2026-09-03T16:00:00+10:00', revised: '2026-12-03T16:00:00+11:00', before: [['2026-Q1', -2.1], ['2026-Q2', -2.4]], after: [['2026-Q1', -2.1], ['2026-Q2', -2.6], ['2026-Q3', -2.8]] },
];

const sourceOf = (id: string) => economySeriesById(id)!.source;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-09" as the RBA writes a day. */
const rbaDay = (iso: string) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
function rbaRowDay(period: string): string {
  if (period.includes('Q')) return `01-${MONTHS[Number(period.at(-1)) * 3 - 1]}-${period.slice(0, 4)}`;
  return rbaDay(period.length === 7 ? `${period}-01` : period);
}

/** The agency's reply for one series, in its own format. Every other series has no records. */
function agency(id: string, run: Run, published: string): FetchImpl {
  const spec = sourceOf(id);
  return async (url) => {
    if (spec.agency === 'ABS') {
      if (url !== absSeriesUrl(spec)) return new Response(null, { status: 404 });
      return Response.json({ data: {
        structures: [{ dimensions: { observation: [{ id: 'TIME_PERIOD', values: run.map(([period]) => ({ id: period })) }] } }],
        dataSets: [{ observations: Object.fromEntries(run.map(([, value], index) => [index, [value]])) }],
      } });
    }
    if (url !== rbaTableUrl(spec)) return new Response(null, { status: 404 });
    return new Response([`Publication date,${rbaDay(published)}`, `Series ID,${spec.seriesId}`, ...run.map(([period, value]) => `${rbaRowDay(period)},${value ?? ''}`)].join('\n'));
  };
}

function reset() {
  resetCacheForTests();
  resetHoldsForTests();
  resetMonthlyPricesForTests();
}
beforeEach(() => {
  reset();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  reset();
});

const held = (run: Run) => run.flatMap(([period, value]) => (value === null ? [] : [{ period, value }]));

describe('sixteen Australian releases', () => {
  it.each(RELEASES)('$id gives back what was held before and after its revision', async ({ id, unit, first, revised, before, after }) => {
    const def = economySeriesById(id)!;
    const [firstMs, revisedMs] = [Date.parse(first), Date.parse(revised)];
    const live = async (at: number, run: Run, published: string) => {
      vi.setSystemTime(at);
      const { indicators } = await getEconomySnapshot({ fetchImpl: agency(id, run, published), sleep: async () => {} });
      return indicators.find((i) => i.id === id)!;
    };
    expect((await live(firstMs, before, first.slice(0, 10))).history).toEqual(held(before));
    // The same figures read again later must not make the first reading look newer than it was.
    await live(firstMs + 7 * HOUR, before, first.slice(0, 10));
    expect((await live(revisedMs, after, revised.slice(0, 10))).history).toEqual(held(after));

    vi.setSystemTime(revisedMs + 24 * HOUR);
    let requests = 0;
    const replay = async (asOfMs: number) => {
      const { indicators } = await getEconomySnapshot({ asOfMs, kept: true, fetchImpl: async () => { requests += 1; return new Response(null, { status: 404 }); } });
      return indicators.find((i) => i.id === id)!;
    };
    expect(await replay(firstMs - 1)).toMatchObject({ provenance: 'unavailable', value: NaN, period: '', history: [] });
    for (const [asOf, run, readAt] of [[firstMs, before, first], [revisedMs - 1, before, first], [revisedMs, after, revised]] as const) {
      const then = await replay(asOf);
      const latest = held(run).at(-1)!;
      expect(then).toMatchObject({
        provenance: 'kept', value: latest.value, period: latest.period, unit, agency: def.source.agency, sourceUrl: def.sourceUrl,
        kept: { readAt: new Date(readAt).toISOString() },
      });
      // The whole run is the one held then. A period the agency left out stays out.
      expect(then.history).toEqual(held(run));
      expect(then.published).toBe(def.source.agency === 'RBA' ? readAt.slice(0, 10) : undefined);
      // The day's own figure is not called a move, and no later release is named.
      expect(then.direction).toBeUndefined();
      expect(then.kept?.newerDue).toBeUndefined();
    }
    expect(requests).toBe(0);
  });
});

describe('four IMF monthly prices, read on Washington time', () => {
  const first = Date.parse('2026-10-05T09:00:00-04:00');
  const revised = Date.parse('2026-11-04T09:00:00-05:00'); // after the clocks change there
  const csv = (month: string, price: number, prior: Record<string, number | null>) => [
    'COUNTRY,INDICATOR,DATA_TRANSFORMATION,FREQUENCY,TIME_PERIOD,OBS_VALUE,SCALE',
    ...Object.entries(prior).map(([code, value]) => `G001,${code},USD,M,2026-M08,${value ?? ''},0`),
    ...Object.values(MONTHLY_SERIES).map(({ code }) => `G001,${code},USD,M,${month},${price},0`),
  ].join('\n');
  // Uranium has no August figure, so its September has nothing to be compared with.
  const prior = Object.fromEntries(Object.values(MONTHLY_SERIES).map(({ code }) => [code, code === 'PURAN' ? null : 100]));

  it.each(Object.entries(MONTHLY_SERIES))('%s gives back the average held before and after its revision', async (name, { code, per }) => {
    let requests = 0;
    const read = async (price: number, asOf?: number) => {
      const prices = await readMonthlyPrices(asOf, async () => { requests += 1; return new Response(csv('2026-M09', price, prior)); }, 'fixture', 'offline');
      return prices.status === 'ok' ? prices.prices[name] : prices.status;
    };
    for (const [at, price] of [[first, 125], [first + 7 * HOUR, 125], [revised, 150]] as const) {
      vi.setSystemTime(at);
      await read(price);
    }
    expect(requests).toBe(3);
    const was = (price: number) => ({ price, month: '2026-09', per, monthPct: code === 'PURAN' ? null : price - 100 });
    vi.setSystemTime(revised + 24 * HOUR);
    expect(await read(999, first - 1)).toBe('failed');
    expect(await read(999, first)).toMatchObject(was(125));
    expect(await read(999, revised - 1)).toMatchObject(was(125));
    expect(await read(999, revised)).toMatchObject(was(150));
    expect(requests).toBe(3);
  });
});

describe('three US series, read on Washington time', () => {
  // The first is just before midnight in Washington, when it is already the next day in UTC.
  const first = Date.parse('2026-12-10T23:30:00-05:00');
  const revised = Date.parse('2027-01-13T08:31:00-05:00');
  const before = { '2025-11': '100', '2026-10': '4.2', '2026-11': '103' };
  const after = { '2025-11': '100', '2025-12': '100', '2026-10': '4.2', '2026-11': '104', '2026-12': '105' };
  const reply = (key: string, months: Record<string, string>, preliminary: string) => Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: [{
    seriesID: key,
    data: Object.entries(months).map(([month, value]) => ({ year: month.slice(0, 4), period: `M${month.slice(5)}`, value, footnotes: [month === preliminary ? { code: 'P', text: 'Preliminary.' } : {}] })),
  }] } });

  it.each([
    ['usCpi', 'CUUR0000SA0', 'yearChange', [3], [4, 5]],
    ['usCoreCpi', 'CUUR0000SA0L1E', 'yearChange', [3], [4, 5]],
    ['usUnemployment', 'LNS14000000', 'percent', [100, 4.2, 103], [100, 100, 4.2, 104, 105]],
  ] as const)('%s gives back what was held before and after its revision', async (id, key, unit, was, is) => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    for (const [at, months, preliminary] of [[first, before, '2026-11'], [first + 24 * HOUR, before, '2026-11'], [revised, after, '2026-12']] as const) {
      vi.setSystemTime(at);
      fetched.mockResolvedValueOnce(reply(key, months, preliminary));
      expect((await getUsFigures()).indicators.map((i) => [i.id, i.provenance])).toEqual([[id, 'live']]);
    }
    vi.setSystemTime(revised + 24 * HOUR);
    expect(await keptUsFigures(first - 1)).toEqual({ indicators: [] });
    for (const [asOf, values, period, readOn] of [[first, was, '2026-11', '2026-12-10'], [revised - 1, was, '2026-11', '2026-12-10'], [revised, is, '2026-12', '2027-01-13']] as const) {
      const then = await keptUsFigures(asOf);
      expect(then.readOn).toBe(readOn);
      expect(then.indicators).toHaveLength(1);
      expect(then.indicators[0]).toMatchObject({ id, unit, agency: 'BLS', seriesKey: key, provenance: 'kept', period, status: 'preliminary' });
      expect(then.indicators[0]!.history.map(({ value }) => Number(value.toFixed(6)))).toEqual(values);
    }
    expect(fetched).toHaveBeenCalledTimes(3);
  });
});

it('is twenty releases', () => {
  expect(new Set([...RELEASES.map((r) => r.id), ...Object.keys(MONTHLY_SERIES)]).size).toBe(20);
});
