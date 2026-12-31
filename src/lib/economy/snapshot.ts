/**
 * The live Australian economic snapshot: every registry series fetched, cached and shaped
 * into indicators, plus the two figures that only exist by combining published ones -
 * the change over a year (from levels) and real wages (wage growth minus inflation over the
 * SAME period).
 *
 * Caching follows the repo rule (src/lib/cache.ts): only a VALID result is stored. A series
 * that failed is not cached, so a transient ABS outage costs one slow render, not six hours
 * of a page claiming the figure is missing. ABS releases are quarterly/monthly; 6 hours of
 * staleness is invisible in practice, and every figure on the page carries its own period,
 * so a cached value can be older but never wrong.
 *
 * Beside it, the last full read of each series is kept for 120 days (`loadKept`), for the pages that would rather
 * show the last figure with its date than nothing while an agency does not answer. It is marked 'kept', never 'live'.
 *
 * refresh.ts reads every ABS series once a day and stores both, so a page finds the figure here and does not wait on
 * the ABS. With no copy of its own, a page that takes kept figures gets the six the RBA republishes (stand-ins.ts),
 * marked 'kept' too. Each lasting copy also holds its earlier readings (vintages.ts), so `asOfMs` gives back the figure
 * as it stood before a revision. Order, always: the ABS's own answer, then the last one Lyra read from it, then the RBA's table.
 */
import { cacheGet, cacheSet } from '@/lib/cache';
import { createHold } from '@/lib/server-hold';
import { absSeriesUrl, fetchAbsSeries, type FetchImpl } from './abs';
import { yearEarlier, periodEndMonth } from './period';
import { fetchRbaColumn, rbaPublishedBy, rbaTableUrl, withYearChange } from './rba';
import { ABS_SWITCHED_OFF, absSwitchedOff, newerDueSince, nextAbsReleaseAt } from './release-dates';
import { CONTEXT_SERIES, ECONOMY_SERIES, seriesKeyLabel, type EconomySeriesDef, type EconomySourceSpec } from './series';
import { RBA_TABLES_PAGE, STAND_INS } from './stand-ins';
import type { EconomyDirection, EconomyIndicator, EconomyObservation } from './types';
import { asHeldAt, capturedAt, datesOf, type DatedSeries } from './vintages';

export const ECONOMY_CACHE_TTL_SECONDS = 6 * 60 * 60;

/** How long the last full read is kept. A quarterly figure is the newest there is for three months. */
export const ECONOMY_KEPT_TTL_SECONDS = 120 * 24 * 60 * 60;

/** How long the daily read's figures open a page before it asks the ABS itself: a day, and room for a late start. */
export const ECONOMY_DAILY_TTL_SECONDS = 26 * 60 * 60;

/** Bump when the indicator shape or a series key changes, so old cache entries are ignored. */
const CACHE_VERSION = 'v1';

export interface EconomySnapshotOptions {
  /** Replay only observations captured by this instant. Never ask a current feed for an earlier vintage. */
  asOfMs?: number;
  fetchImpl?: FetchImpl;
  sleep?: (ms: number) => Promise<void>;
  /** Default true. Tests turn it off so each case fetches what it injected. */
  useCache?: boolean;
  /** Opt into the longer history on the Economy screen only. */
  charts?: boolean;
  /** Where a series fails, give the last figure read, marked 'kept'. For a page that says so beside it. */
  kept?: boolean;
}

/** The last full read of one series, with where it came from, its latest period, when it was read and what it said before. */
interface KeptSeries extends DatedSeries {
  source: string;
  period: string;
}

interface LoadedSeries {
  observations: EconomyObservation[];
  /** Set when the agency did not answer and these are the last ones read. */
  readAt?: string;
  /** The day the RBA dated the table. */
  published?: string | null;
}

/** One of the RBA's columns standing in for an ABS series, with the day the RBA published it. */
interface StandInSeries extends KeptSeries {
  published: string | null;
}

function sourceUrlFor(spec: EconomySourceSpec): string {
  return spec.agency === 'ABS' ? absSeriesUrl(spec) : rbaTableUrl(spec);
}

/** What a stored series is filed under: the request it came from, and the column for an RBA table. */
export const sourceOf = (spec: EconomySourceSpec) => `${sourceUrlFor(spec)}${spec.agency === 'RBA' ? `#${spec.seriesId}` : ''}`;

/** The kept copy, or null when there is none or it is not this series' own. */
export async function loadKept(source: string): Promise<KeptSeries | null> {
  return whole(await cacheGet<KeptSeries>(`economy:au:kept:${CACHE_VERSION}:${source}`), source);
}

/** A stored copy, when it is this series' own and complete. */
function whole<T extends KeptSeries>(kept: T | null, source: string): T | null {
  if (!kept || kept.source !== source || !Array.isArray(kept.observations)) return null;
  const at = capturedAt(kept.readAt);
  if (!Number.isFinite(at) || at > Date.now()) return null;
  const latest = kept.observations[kept.observations.length - 1];
  return latest && latest.period === kept.period ? kept : null;
}

/** A shorter reply can revise an exact suffix of the same series. Keep the earlier history and
 * never renew a copy on a truncated repeat, a gap in the overlap or a move backwards in time. */
async function keep(source: string, observations: EconomyObservation[], published?: string | null): Promise<{ history: EconomyObservation[]; stored: boolean } | null> {
  const period = observations[observations.length - 1]!.period;
  const before = await loadKept(source);
  if (before && period < before.period) return null;
  let history = observations;
  if (before && observations.length < before.observations.length) {
    const start = before.observations.length - observations.length;
    const suffix = before.observations.slice(start);
    if (observations.some((point, index) => point.period !== suffix[index]!.period || !Number.isFinite(point.value))) return null;
    if (observations.every((point, index) => point.value === suffix[index]!.value && point.status === suffix[index]!.status)) return null;
    history = [...before.observations.slice(0, start), ...observations];
  }
  const read: DatedSeries = { readAt: new Date().toISOString(), published, observations: history };
  const copy: KeptSeries = { source, period, ...read, ...datesOf(before, read) };
  const stored = await cacheSet(`economy:au:kept:${CACHE_VERSION}:${source}`, copy, ECONOMY_KEPT_TTL_SECONDS);
  return { history, stored };
}

/** How long a figure may open pages as the latest: never past the moment the ABS next publishes it, so the first page after that asks. */
function freshSeconds(id: string, seconds: number, now: Date): number {
  const next = nextAbsReleaseAt(id, now);
  return next ? Math.max(1, Math.min(seconds, Math.floor((next.getTime() - now.getTime()) / 1000))) : seconds;
}

/**
 * The daily read's store: the copy that lasts, then the one pages open with. False for a part of a read, which replaces
 * neither. On the day a release is due the ABS may not have it up yet, so that day's copy is asked for again after six hours.
 */
export async function storeDaily(id: string, source: string, observations: EconomyObservation[]): Promise<boolean> {
  if (!observations.length) return false;
  const saved = await keep(source, observations);
  if (!saved?.stored) return false;
  const now = new Date();
  const releaseDay = newerDueSince(id, new Date(now.getTime() - 24 * 60 * 60 * 1000), now) !== null;
  const seconds = freshSeconds(id, releaseDay ? ECONOMY_CACHE_TTL_SECONDS : ECONOMY_DAILY_TTL_SECONDS, now);
  return cacheSet(`economy:au:${CACHE_VERSION}:${source}`, saved.history, seconds);
}

/** How long a page leaves the ABS alone after it did not answer: ten minutes, or an hour inside the shutdown it announced, and never past its end. */
function restSeconds(now: Date): number {
  if (!absSwitchedOff(now)) return 10 * 60;
  return Math.max(1, Math.min(60 * 60, Math.floor((Date.parse(ABS_SWITCHED_OFF.until) - now.getTime()) / 1000)));
}

/**
 * The RBA's copy of an ABS figure, or null when it has none that is the same series. Read again after six hours; when
 * the RBA does not answer either, the last copy read stays, with the time it was read.
 */
export async function loadStandIn(id: string, options: EconomySnapshotOptions): Promise<StandInSeries | null> {
  const standIn = STAND_INS[id];
  if (!standIn) return null;
  const useCache = options.useCache ?? true;
  const source = sourceOf(standIn.spec);
  const cacheKey = `economy:au:standin:${CACHE_VERSION}:${source}`;
  const cached = useCache ? await cacheGet<StandInSeries>(cacheKey) : null;
  // A new download cannot recover an older version of this column on the same day.
  if (cached?.source === source && capturedAt(cached.readAt) > Date.now()) return null;
  const copy = whole(cached, source);
  const held = copy && rbaPublishedBy(copy.published, new Date(copy.readAt)) ? copy : null;
  if (options.asOfMs !== undefined) {
    const then = held && asHeldAt(held, options.asOfMs);
    return then && rbaPublishedBy(then.published ?? null, new Date(then.readAt))
      ? { source, period: then.observations[then.observations.length - 1]!.period, readAt: then.readAt, observations: then.observations, published: then.published ?? null } : null;
  }
  if (held && Date.now() - Date.parse(held.readAt) < ECONOMY_CACHE_TTL_SECONDS * 1000) return held;
  const { observations, published } = await fetchRbaColumn(standIn.spec, { fetchImpl: options.fetchImpl, sleep: options.sleep });
  const latest = observations[observations.length - 1];
  if (!latest) return held;
  const dated = { readAt: new Date().toISOString(), published, observations };
  const read: StandInSeries = { source, period: latest.period, ...dated, ...datesOf(copy, dated) };
  if (useCache) await cacheSet(cacheKey, read, ECONOMY_KEPT_TTL_SECONDS);
  return read;
}

/**
 * One page reads every series, and Home reads them twice, so what the store answered is held here for a few minutes.
 * Each series is held by itself, never past its next release. A missing one is never held as missing: only the fact
 * that its agency is being left alone is, for a minute.
 */
const HELD_SECONDS = 5 * 60;
const HELD_RESTING_SECONDS = 60;
// Keep the read instant with new RBA copies. ABS and older cache entries are arrays.
type CachedFigures = EconomyObservation[] | { readAt: number; observations: EconomyObservation[]; published?: string | null };
const figures = createHold<CachedFigures>();
const resting = createHold<true>();
const lastRead = createHold<KeptSeries>();
const standIns = createHold<StandInSeries>();

/** Home's two readings start together, so a question already on its way to the store is shared, not sent twice. */
const asking = new Map<string, Promise<unknown>>();
function askStore<T>(key: string): Promise<T | null> {
  const underWay = asking.get(key) as Promise<T | null> | undefined;
  if (underWay) return underWay;
  const asked = cacheGet<T>(key).finally(() => asking.delete(key));
  asking.set(key, asked);
  return asked;
}

const heldSeconds = (id: string, spec: EconomySourceSpec, now: Date): number => (spec.agency === 'ABS' ? freshSeconds(id, HELD_SECONDS, now) : HELD_SECONDS);

/** Fetch one source spec through the cache, storing only a non-empty result. */
async function loadSeries(id: string, spec: EconomySourceSpec, options: EconomySnapshotOptions): Promise<LoadedSeries> {
  const useCache = options.useCache ?? true;
  const source = sourceOf(spec);
  if (options.asOfMs !== undefined) {
    // The short-lived arrays have no capture timestamp. Replay only the dated copy.
    const copy = useCache ? await loadKept(source) : null;
    return (copy && asHeldAt(copy, options.asOfMs)) ?? { observations: [] };
  }
  const cacheKey = `economy:au:${CACHE_VERSION}:${source}`;
  // An ABS that has just not answered is left alone for a while, so the next reader does not wait on it too. A message
  // that takes no kept figure still asks, except inside the shutdown the ABS announced.
  const now = new Date();
  const off = absSwitchedOff(now);
  const mayRest = spec.agency === 'ABS' && useCache && Boolean(off || options.kept);
  const knownResting = mayRest && resting.get(cacheKey) === true;
  if (useCache && !knownResting) {
    const held = figures.get(cacheKey);
    const hit = held ?? await askStore<CachedFigures>(cacheKey);
    if (hit) {
      if (!Array.isArray(hit) && (!Number.isFinite(hit.readAt) || hit.readAt > now.getTime())) return { observations: [] };
      const observations = Array.isArray(hit) ? hit : hit.observations;
      if (observations?.length) {
        if (!held) figures.set(cacheKey, hit, heldSeconds(id, spec, now));
        return { observations, published: Array.isArray(hit) ? null : hit.published };
      }
    }
  }
  const fetchOpts = { fetchImpl: options.fetchImpl, sleep: options.sleep };
  const restKey = `economy:au:unanswered:${CACHE_VERSION}:${source}`;
  const leftAlone = knownResting || (mayRest && (await askStore<boolean>(restKey)) === true);
  if (leftAlone && !knownResting) resting.set(cacheKey, true, HELD_RESTING_SECONDS);
  let unanswered = false;
  const { observations, published }: LoadedSeries = leftAlone ? { observations: [] }
    : spec.agency === 'RBA' ? await fetchRbaColumn(spec, fetchOpts)
    : { observations: await fetchAbsSeries(spec, { ...fetchOpts, onNoAnswer: () => { unanswered = true; }, ...(off ? { maxAttempts: 1 } : {}) }) };
  if (observations.length > 0) {
    if (!useCache) return { observations, published };
    const saved = await keep(source, observations, published);
    if (saved) {
      // A valid revision has the same history on this page, the next page and the kept copy.
      const ttl = spec.agency === 'ABS' ? freshSeconds(id, ECONOMY_CACHE_TTL_SECONDS, now) : ECONOMY_CACHE_TTL_SECONDS;
      const copy: CachedFigures = spec.agency === 'RBA' ? { readAt: Date.now(), observations: saved.history, published } : saved.history;
      await cacheSet(cacheKey, copy, ttl);
      return { observations: saved.history, published };
    }
    // A rejected partial reply takes the ordinary kept or unavailable path.
  }
  let last = useCache && options.kept ? whole(lastRead.get(source) ?? null, source) : null;
  if (!last && useCache && options.kept) {
    last = await loadKept(source);
    if (last) lastRead.set(source, last, HELD_SECONDS);
  }
  // Outside that shutdown it rests only where there is something to show: a figure with nothing in its place is asked for again.
  if (unanswered && useCache && (off || last || (options.kept && id in STAND_INS))) await cacheSet(restKey, true, restSeconds(now));
  return last ? { observations: last.observations, readAt: last.readAt, published: last.published } : { observations: [] };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Direction of the latest move, judged on the 1-decimal figure a reader sees - so the arrow
 * can never point "up" between two values that both display as 4.7%.
 * - A CHANGE series (q/q %, contribution points): the sign of the value itself.
 * - A LEVEL series (a rate like unemployment, a yearly % like CPI): against the previous value.
 */
function directionOf(def: EconomySeriesDef, value: number, previous: number): EconomyDirection | undefined {
  if (!Number.isFinite(value)) return undefined;
  if (def.unit === 'percentChange' || def.unit === 'points') {
    const v = round1(value);
    return v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
  }
  if (!Number.isFinite(previous)) return undefined;
  const diff = round1(value) - round1(previous);
  return Math.abs(diff) < 0.05 ? 'flat' : diff > 0 ? 'up' : 'down';
}

/** Change over a year from a level series, matched by PERIOD (never by array offset - a gap
 *  in the series would silently compare the wrong quarters). */
function annualFromLevels(levels: EconomyObservation[]): { annual: number; span: string } {
  const latest = levels[levels.length - 1];
  if (!latest) return { annual: Number.NaN, span: '' };
  const earlierPeriod = yearEarlier(latest.period);
  const earlier = earlierPeriod ? levels.find((o) => o.period === earlierPeriod) : undefined;
  if (!earlier || earlier.value === 0) return { annual: Number.NaN, span: '' };
  return {
    annual: Math.round((latest.value / earlier.value - 1) * 10000) / 100,
    span: `${earlier.period} to ${latest.period}`,
  };
}

function keptNote(id: string, readAt: string): NonNullable<EconomyIndicator['kept']> {
  const newerDue = newerDueSince(id, new Date(readAt), new Date());
  return { readAt, ...(newerDue ? { newerDue } : {}) };
}

/**
 * An ABS figure as the RBA's table gives it. The RBA updates a table the day after the ABS's release, so what is due is
 * counted from the day the RBA published the column (to the end of it), not from when Lyra read it. Its run is the
 * RBA's alone, and like every kept figure it points nowhere and feeds no verdict.
 */
function standInIndicator(def: EconomySeriesDef, read: StandInSeries): EconomyIndicator {
  const { spec, unit, measures } = STAND_INS[def.id]!;
  const table = spec.table.toUpperCase();
  const newerDue = newerDueSince(def.id, new Date(read.published ? `${read.published}T12:00:00Z` : read.readAt), new Date());
  return {
    ...buildIndicator({ ...def, unit: unit ?? def.unit, measures: measures ?? def.measures, levels: undefined }, read.observations, [], read.readAt, read.published),
    kept: { readAt: read.readAt, via: table, ...(newerDue ? { newerDue } : {}) },
    seriesKey: `ABS, through RBA table ${table} ${spec.seriesId}`,
    sourceUrl: RBA_TABLES_PAGE,
  };
}

/** The earlier of two read times; a figure worked out from two series is as old as the older one. */
const olderRead = (a?: string, b?: string) => (a && b ? (Date.parse(a) < Date.parse(b) ? a : b) : a ?? b);

/**
 * `previous` is the row before the latest by position. The ABS parser drops a row published as null,
 * so across a gap it is older than the period just before: every line that compares the two reads
 * `gapPeriod` (period.ts) and names the earlier period when they are not neighbours.
 */
function buildIndicator(def: EconomySeriesDef, series: EconomyObservation[], levels: EconomyObservation[], readAt?: string, published?: string | null): EconomyIndicator {
  const latest = series[series.length - 1];
  const prior = series[series.length - 2];
  const value = latest?.value ?? Number.NaN;
  const previous = prior?.value ?? Number.NaN;
  const { annual, span } = def.levels ? annualFromLevels(levels) : { annual: Number.NaN, span: '' };
  return {
    id: def.id,
    label: def.label,
    value,
    previous,
    unit: def.unit,
    period: latest?.period ?? '',
    // A kept figure is not news, so it points nowhere.
    direction: readAt ? undefined : directionOf(def, value, previous),
    provenance: !latest ? 'unavailable' : readAt ? 'kept' : 'live',
    ...(latest && readAt ? { kept: keptNote(def.id, readAt) } : {}),
    ...(latest?.status ? { status: latest.status } : {}),
    ...(latest && published ? { published } : {}),
    measures: def.measures,
    agency: def.source.agency,
    seriesKey: seriesKeyLabel(def),
    sourceUrl: def.sourceUrl,
    history: series.slice(-8),
    annual,
    annualSpan: span,
  };
}

/**
 * Real wage growth: wage growth over a year minus headline inflation over the SAME year.
 * The WPI is quarterly and the CPI monthly, so we take the CPI reading for the quarter's final
 * month - mixing the June-quarter WPI with September CPI would be comparing different years.
 * A simple difference, the standard approximation; labelled as exactly that.
 */
export function deriveRealWages(wages: EconomyIndicator | undefined, cpi: EconomyIndicator | undefined): EconomyIndicator {
  const base: EconomyIndicator = {
    id: 'realWages',
    label: 'Real wage growth',
    value: Number.NaN,
    previous: Number.NaN,
    unit: 'percent',
    period: '',
    provenance: 'unavailable',
    measures: 'Wage growth minus inflation over the same year. Below zero, pay is buying less than it did.',
    agency: 'ABS',
    seriesKey: 'ABS WPI 3.THRPEB.7.TOT.10.AUS.Q minus ABS CPI 3.10001.10.50.M, same period',
    sourceUrl: wages?.sourceUrl ?? '',
    history: [],
    annual: Number.NaN,
    annualSpan: '',
  };
  if (!wages || !cpi || wages.provenance === 'unavailable' || cpi.provenance === 'unavailable') return base;
  // One side from the ABS and the other through the RBA is two sources in one sum.
  if (wages.kept?.via !== cpi.kept?.via) return base;
  const readAt = olderRead(wages.kept?.readAt, cpi.kept?.readAt);

  const cpiAt = (period: string) => cpi.history.find((o) => o.period === periodEndMonth(period))?.value;
  const points: EconomyObservation[] = [];
  for (const w of wages.history) {
    const c = cpiAt(w.period);
    if (c !== undefined && Number.isFinite(c) && Number.isFinite(w.value)) points.push({ period: w.period, value: Math.round((w.value - c) * 10) / 10 });
  }
  const latest = points[points.length - 1];
  // The living-standards answer quotes the latest wage. An older match cannot explain it.
  if (!latest || latest.period !== wages.period) return base;
  const prior = points[points.length - 2];
  const previous = prior?.value ?? Number.NaN;
  const diff = Number.isFinite(previous) ? round1(latest.value) - round1(previous) : Number.NaN;
  return {
    ...base,
    value: latest.value,
    previous,
    period: latest.period,
    direction: !readAt && Number.isFinite(diff) ? (Math.abs(diff) < 0.05 ? 'flat' : diff > 0 ? 'up' : 'down') : undefined,
    provenance: readAt ? 'kept' : 'live',
    ...(readAt ? { kept: keptNote('realWages', readAt) } : {}),
    history: points,
  };
}

/**
 * The line a chart draws where the published series would not show the figure itself (`lineHistory` in types.ts), at most
 * ten years of months. A year's change is worked out as `annual` is, from the same levels, matched by period.
 */
function lineHistoryOf(def: EconomySeriesDef, i: EconomyIndicator, series: EconomyObservation[], levels: EconomyObservation[]): EconomyObservation[] | undefined {
  if (def.levels && Number.isFinite(i.annual)) {
    const yearly = withYearChange(levels, { ...def.levels, yearChange: true });
    // One point is the figure already printed, and a run that ends in another period is not that figure's.
    return yearly.length > 1 && i.annualSpan.endsWith(i.period) ? yearly.slice(-121) : undefined;
  }
  if (def.source.agency === 'RBA' && def.source.frequency === 'daily') {
    return series.filter((day, place) => day.period.slice(0, 7) !== series[place + 1]?.period.slice(0, 7)).slice(-121);
  }
  return undefined;
}

export interface EconomySnapshot {
  indicators: EconomyIndicator[];
  /** When this snapshot was assembled (ISO). Not the data's period - that is per indicator. */
  assembledAt: string;
}

async function heldStandIn(id: string, options: EconomySnapshotOptions): Promise<StandInSeries | null> {
  const useCache = options.useCache ?? true;
  if (options.asOfMs !== undefined) return loadStandIn(id, options);
  const held = useCache ? standIns.get(id) : undefined;
  if (held && capturedAt(held.readAt) <= Date.now()) return held;
  const read = await loadStandIn(id, options);
  if (read && useCache) standIns.set(id, read, HELD_SECONDS);
  return read;
}

/** Fetch every series in parallel and shape the snapshot. Never throws. */
export async function getEconomySnapshot(options: EconomySnapshotOptions = {}): Promise<EconomySnapshot> {
  const loaded = await Promise.all(
    [...ECONOMY_SERIES, ...CONTEXT_SERIES].map(async (def) => {
      const [loadedSeries, loadedLevels] = await Promise.all([
        loadSeries(def.id, def.source, options),
        def.levels ? loadSeries(def.id, def.levels, options) : Promise.resolve<LoadedSeries>({ observations: [] }),
      ]);
      const standIn = options.kept && def.source.agency === 'ABS' && !loadedSeries.observations.length ? await heldStandIn(def.id, options) : null;
      if (standIn) {
        const indicator = standInIndicator(def, standIn);
        if (options.charts && standIn.observations.length > indicator.history.length) indicator.chartHistory = standIn.observations.slice(-121);
        return { indicator, series: standIn.observations };
      }
      const series = loadedSeries.observations;
      const kept = loadedSeries.readAt !== undefined;
      const latest = series[series.length - 1]?.period ?? '';
      // A year's change never mixes the two: a live figure takes live levels only, and a kept one none newer than itself.
      const levels = kept ? loadedLevels.observations.filter((o) => o.period <= latest) : loadedLevels.readAt ? [] : loadedLevels.observations;
      const readAt = kept ? olderRead(loadedSeries.readAt, loadedLevels.readAt) : undefined;
      const indicator = buildIndicator(def, series, levels, readAt, loadedSeries.published);
      if (options.charts && series.length > indicator.history.length) indicator.chartHistory = series.slice(-121);
      const line = options.charts ? lineHistoryOf(def, indicator, series, levels) : undefined;
      if (line) indicator.lineHistory = line;
      return { indicator, series };
    }),
  );
  const indicators = loaded.map((l) => l.indicator);

  // An indicator keeps 8 points of history for display, but the real-wage join needs the CPI
  // months that line up with every WPI quarter - so it reads CPI's full fetched run.
  const cpi = loaded.find((l) => l.indicator.id === 'cpi');
  const wages = indicators.find((i) => i.id === 'wages');
  const realWages = deriveRealWages(wages, cpi ? { ...cpi.indicator, history: cpi.series } : undefined);

  if (options.charts && wages?.chartHistory && cpi) {
    realWages.chartHistory = deriveRealWages({ ...wages, history: wages.chartHistory }, { ...cpi.indicator, history: cpi.series }).history;
  }
  indicators.push(realWages);
  if (options.asOfMs !== undefined) {
    // No present-day release reminders on a replay.
    for (const indicator of indicators) if (indicator.kept) delete indicator.kept.newerDue;
  }
  return { indicators, assembledAt: new Date().toISOString() };
}
