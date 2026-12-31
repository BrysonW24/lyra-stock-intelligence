/**
 * US prices and unemployment, from the Bureau of Labor Statistics' public data service. It needs no key and allows 25
 * requests a day: all three series are one request, kept for a day. Kept apart from the Australian read, so a US
 * figure never reaches a verdict about Australia. Show PRICES_CREDIT and `readOn` wherever these are.
 */
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { yearEarlier } from './period';
import type { EconomyIndicator, EconomyObservation } from './types';

const SERVICE = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
/** The service gives ten years at most in one request. */
const YEARS = 10;
const REST_MS = 6 * 3_600_000;

type Spec = Pick<EconomyIndicator, 'id' | 'label' | 'unit' | 'measures' | 'seriesKey' | 'sourceUrl'>;
/** The price indexes are the ones not adjusted for the season, which is how the Bureau gives a change over a year. */
const SERIES: Spec[] = [
  { id: 'usCpi', label: 'US inflation', unit: 'yearChange', measures: 'How much US consumer prices rose over a year.', seriesKey: 'CUUR0000SA0', sourceUrl: 'https://www.bls.gov/cpi/' },
  { id: 'usCoreCpi', label: 'US core inflation', unit: 'yearChange', measures: 'How much US consumer prices rose over a year, leaving out food and energy.', seriesKey: 'CUUR0000SA0L1E', sourceUrl: 'https://www.bls.gov/cpi/' },
  { id: 'usUnemployment', label: 'US unemployment', unit: 'percent', measures: 'The share of the US workforce out of work and looking.', seriesKey: 'LNS14000000', sourceUrl: 'https://www.bls.gov/cps/' },
];

export interface UsFigures {
  indicators: EconomyIndicator[];
  /** The day they were read, as YYYY-MM-DD in Washington, where the Bureau is. */
  readOn?: string;
}

const Answer = z.object({
  status: z.literal('REQUEST_SUCCEEDED'),
  Results: z.object({
    series: z.array(z.object({ seriesID: z.string(), data: z.array(z.object({ year: z.string(), period: z.string(), value: z.string() })) })).min(1),
  }),
});

/** Months oldest first. A yearly average is not a month, and a month the Bureau never published ("-") is left out. */
function monthsOf(rows: { year: string; period: string; value: string }[]): EconomyObservation[] {
  return rows
    .filter(({ period, value }) => /^M(0[1-9]|1[0-2])$/.test(period) && Number(value) > 0)
    .map(({ year, period, value }) => ({ period: `${year}-${period.slice(1)}`, value: Number(value) }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

/** Each month against the same month a year before. No figure where either was not published: none is filled in. */
function overAYear(levels: EconomyObservation[]): EconomyObservation[] {
  const at = new Map(levels.map(({ period, value }) => [period, value]));
  return levels.flatMap(({ period, value }) => {
    const before = at.get(yearEarlier(period) ?? '');
    return before ? [{ period, value: (value / before - 1) * 100 }] : [];
  });
}

/** The Bureau's answer as figures. A series it left out, or with too little to show, is left out here. */
export function usFiguresFrom(answer: unknown): EconomyIndicator[] {
  const { series } = Answer.parse(answer).Results;
  return SERIES.flatMap((spec) => {
    const months = monthsOf(series.find(({ seriesID }) => seriesID === spec.seriesKey)?.data ?? []);
    const history = spec.unit === 'yearChange' ? overAYear(months) : months;
    const last = history[history.length - 1];
    // The newest month the Bureau gave must be the one shown, or an older figure would pass for the latest.
    if (!last || last.period !== months[months.length - 1]?.period) return [];
    return [{
      ...spec, agency: 'BLS' as const, provenance: 'live' as const, value: last.value, previous: history[history.length - 2]?.value ?? Number.NaN,
      period: last.period, history, annual: Number.NaN, annualSpan: '',
    }];
  });
}

const washingtonDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

let restUntil = 0;

/** One request for every series. A failure throws, so it is never kept, and this server asks no more for six hours. */
export async function readUsFigures(): Promise<UsFigures> {
  const now = new Date();
  if (now.getTime() < restUntil) throw new Error('resting after a failed read');
  try {
    const readOn = washingtonDay(now);
    const year = Number(readOn.slice(0, 4));
    const res = await fetch(SERVICE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesid: SERIES.map(({ seriesKey }) => seriesKey), startyear: String(year - YEARS + 1), endyear: String(year) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`the Bureau answered ${res.status}`);
    const indicators = usFiguresFrom(await res.json());
    if (indicators.length === 0) throw new Error('the Bureau gave no figure');
    return { indicators, readOn };
  } catch (error) {
    restUntil = now.getTime() + REST_MS;
    throw error;
  }
}

const kept = unstable_cache(readUsFigures, ['us-figures-v1'], { revalidate: 86_400 });

/** Never fails: with nothing read, there are no US charts. */
export async function getUsFigures(): Promise<UsFigures> {
  try {
    return await kept();
  } catch {
    return { indicators: [] };
  }
}
