/**
 * US prices and unemployment, from the Bureau of Labor Statistics' public data service. It needs no key and allows 25
 * requests a day: all three series are one request, kept for a day. Kept apart from the Australian read, so a US
 * figure never reaches a verdict about Australia. Show PRICES_CREDIT and `readOn` wherever these are.
 *
 * Each read is also kept for 120 days with the readings before it (vintages.ts), all three series in one entry: the
 * Bureau revises a month by publishing it again. When it does not answer, the last read is given, marked 'kept'.
 */
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { cacheGet, cacheGetOrThrow, cacheSet } from '@/lib/cache';
import { createHold } from '@/lib/server-hold';
import { yearEarlier } from './period';
import type { EconomyIndicator, EconomyObservation } from './types';
import { asHeldAt, capturedAt, datesOf, type DatedSeries } from './vintages';

const SERVICE = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
/** The service gives ten years at most in one request. */
const YEARS = 10;
const REST_MS = 6 * 3_600_000;
const KEPT_KEY = 'economy:us:kept:v1';
const KEPT_SECONDS = 120 * 86_400;
const HELD_SECONDS = 5 * 60;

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
  /** The moment of a read that was answered. */
  readAt?: string;
}

const Footnote = z.object({ code: z.string().nullish(), text: z.string().nullish() });
const Row = z.object({ year: z.string(), period: z.string(), value: z.string(), footnotes: z.array(Footnote).nullish() });
type Row = z.infer<typeof Row>;
const Answer = z.object({
  status: z.literal('REQUEST_SUCCEEDED'),
  Results: z.object({ series: z.array(z.object({ seriesID: z.string(), data: z.array(Row) })).min(1) }),
});

/** Each series' months, by its key. */
type Months = Map<string, EconomyObservation[]>;

/** The Bureau's own mark on a month, from its footnotes. Any other footnote is not a mark. */
function markOf({ footnotes }: Row): Pick<EconomyObservation, 'status'> {
  const says = (code: string, word: RegExp) => footnotes?.some((note) => note.code?.toUpperCase() === code || word.test(note.text ?? ''));
  if (says('P', /^\s*preliminary\b/i)) return { status: 'preliminary' };
  return says('R', /^\s*revised\b/i) ? { status: 'revised' } : {};
}

/** Months oldest first. A yearly average is not a month, and a month the Bureau never published ("-") is left out. */
function monthsOf(rows: Row[]): EconomyObservation[] {
  return rows
    .filter(({ period, value }) => /^M(0[1-9]|1[0-2])$/.test(period) && Number(value) > 0)
    .map((row) => ({ period: `${row.year}-${row.period.slice(1)}`, value: Number(row.value), ...markOf(row) }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

function monthsFrom(answer: unknown): Months {
  const { series } = Answer.parse(answer).Results;
  return new Map(series.map(({ seriesID, data }) => [seriesID, monthsOf(data)]));
}

/**
 * Each month against the same month a year before. No figure where either was not published: none is filled in. It is
 * as preliminary as the less settled of the two.
 */
function overAYear(levels: EconomyObservation[]): EconomyObservation[] {
  const at = new Map(levels.map((level) => [level.period, level]));
  return levels.flatMap(({ period, value, status: mark }) => {
    const before = at.get(yearEarlier(period) ?? '');
    if (!before) return [];
    const status = before.status === 'preliminary' ? before.status : mark ?? before.status;
    return [{ period, value: (value / before.value - 1) * 100, ...(status ? { status } : {}) }];
  });
}

/** A series that is not there, or with too little to show, is left out. */
function figuresOf(read: Months): EconomyIndicator[] {
  return SERIES.flatMap((spec) => {
    const months = read.get(spec.seriesKey) ?? [];
    const history = spec.unit === 'yearChange' ? overAYear(months) : months;
    const last = history[history.length - 1];
    // The newest month the Bureau gave must be the one shown, or an older figure would pass for the latest.
    if (!last || last.period !== months[months.length - 1]?.period) return [];
    return [{
      ...spec, agency: 'BLS' as const, provenance: 'live' as const, value: last.value, previous: history[history.length - 2]?.value ?? Number.NaN,
      period: last.period, history, annual: Number.NaN, annualSpan: '', ...(last.status ? { status: last.status } : {}),
    }];
  });
}

/** The Bureau's answer as figures. */
export const usFiguresFrom = (answer: unknown): EconomyIndicator[] => figuresOf(monthsFrom(answer));

/** The last read of each series with the readings before it, by its key. */
type KeptMonths = Record<string, DatedSeries>;

/** Keeps a read beside the ones before it. A reply that stops at an earlier month than the kept one replaces nothing. */
async function keep(read: Months, now: Date): Promise<void> {
  let before: KeptMonths | null;
  try {
    before = await cacheGetOrThrow<KeptMonths>(KEPT_KEY);
  } catch {
    return; // Writing over a copy that could not be read would lose every earlier reading.
  }
  const next: KeptMonths = { ...before };
  for (const { seriesKey } of SERIES) {
    const observations = read.get(seriesKey) ?? [];
    const latest = observations[observations.length - 1];
    const was = before?.[seriesKey] ?? null;
    if (!latest || (was && (capturedAt(was.readAt) > now.getTime() || latest.period < (was.observations[was.observations.length - 1]?.period ?? '')))) continue;
    const dated: DatedSeries = { readAt: now.toISOString(), observations };
    next[seriesKey] = { ...dated, ...datesOf(was, dated) };
  }
  await cacheSet(KEPT_KEY, next, KEPT_SECONDS);
}

const washingtonDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/** When this server last asked and got no answer. */
let failedAt = -Infinity;

/** One request for every series. A failure throws, so it is never kept, and this server asks no more for six hours. */
export async function readUsFigures(): Promise<UsFigures> {
  const now = new Date();
  if (now.getTime() < failedAt + REST_MS) throw new Error('resting after a failed read');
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
    const months = monthsFrom(await res.json());
    const indicators = figuresOf(months);
    if (indicators.length === 0) throw new Error('the Bureau gave no figure');
    await keep(months, now);
    return { indicators, readOn, readAt: now.toISOString() };
  } catch (error) {
    failedAt = now.getTime();
    throw error;
  }
}

const daily = unstable_cache(readUsFigures, ['us-figures-v2'], { revalidate: 86_400 });

/** The figures as Lyra held them at an instant, marked 'kept'. None when nothing had been read by then. */
export async function keptUsFigures(asOfMs: number): Promise<UsFigures> {
  const copies = (await cacheGet<KeptMonths>(KEPT_KEY)) ?? {};
  const months: Months = new Map();
  const readAt = new Map<string, string>();
  for (const [seriesKey, copy] of Object.entries(copies)) {
    const then = asHeldAt(copy, asOfMs);
    if (!then) continue;
    months.set(seriesKey, then.observations);
    readAt.set(seriesKey, then.readAt);
  }
  const indicators = figuresOf(months).map((i) => ({ ...i, provenance: 'kept' as const, kept: { readAt: readAt.get(i.seriesKey)! } }));
  // One day is said for all of them, so it is the oldest.
  const oldest = indicators.map(({ kept }) => kept.readAt).sort()[0];
  return { indicators, ...(oldest ? { readOn: washingtonDay(new Date(oldest)) } : {}) };
}

/** While the Bureau does not answer, pages share one look at the kept copy for a few minutes. */
const lastRead = createHold<UsFigures>();

/**
 * Never fails: the last figures read when there are no new ones, and with none of those either, no US charts.
 * Once a day is up, Next hands back the old answer at once, asks again behind it and hides a failure. So an answer read
 * before this server's last failed read is marked 'kept' too. That shows from the visit after the one that asked.
 */
export async function getUsFigures(): Promise<UsFigures> {
  try {
    const read = await daily();
    const { readAt } = read;
    if (!readAt || Date.parse(readAt) >= failedAt) return read;
    return { ...read, indicators: read.indicators.map((i) => ({ ...i, provenance: 'kept' as const, kept: { readAt } })) };
  } catch {
    const held = lastRead.get(KEPT_KEY);
    if (held) return held;
    const kept = await keptUsFigures(Date.now());
    lastRead.set(KEPT_KEY, kept, HELD_SECONDS);
    return kept;
  }
}
