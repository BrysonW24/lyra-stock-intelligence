/**
 * The earlier readings of one stored series. An agency revises a figure by publishing the same period again, so a copy
 * that is only overwritten forgets what a page showed before. Each copy therefore carries what every earlier reading
 * held that the one after it does not: small, and in the same entry, so nothing more is asked of the store.
 *
 * It holds what Lyra read and when Lyra read it. It never says what an agency published before Lyra looked.
 */
import type { EconomyObservation } from './types';

/** One period as an earlier reading had it. With no value, that reading did not have the period at all. */
type Was = Pick<EconomyObservation, 'period'> & Partial<EconomyObservation>;

interface Vintage {
  /** When this reading was first made (ISO, with its offset). */
  readAt: string;
  /** The day the RBA dated the table it was read from. */
  published?: string | null;
  was: Was[];
}

/** A stored series with its earlier readings, newest first. */
export interface DatedSeries {
  /** When these observations were last read. */
  readAt: string;
  /** When these same observations were first read. Absent on a copy stored before it was kept. */
  since?: string;
  published?: string | null;
  observations: EconomyObservation[];
  earlier?: Vintage[];
}

/** The most earlier readings one series carries. A daily series has one a day, so this is about three months of them. */
const MOST = 60;

/** The instant in a stored time. A local clock string is refused: its instant would change with the host's timezone. */
export function capturedAt(value: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
  const day = value.slice(0, 10);
  return new Date(day).toJSON()?.slice(0, 10) === day ? Date.parse(value) : NaN;
}

const byPeriod = (run: EconomyObservation[]) => new Map(run.map((point) => [point.period, point]));

/** What `run` held that `next` does not, period by period. Empty when the two are the same. */
function differences(run: EconomyObservation[], next: EconomyObservation[]): Was[] {
  const then = byPeriod(run);
  const now = byPeriod(next);
  return [...new Set([...then.keys(), ...now.keys()])]
    .filter((period) => then.get(period)?.value !== now.get(period)?.value || then.get(period)?.status !== now.get(period)?.status)
    .sort()
    .map((period) => then.get(period) ?? { period });
}

/** The dates to store beside a new reading: since when it has stood, and the readings before it. */
export function datesOf(before: DatedSeries | null, next: DatedSeries): Pick<DatedSeries, 'since' | 'earlier'> {
  if (!before) return { since: next.readAt };
  const was = differences(before.observations, next.observations);
  const since = before.since ?? before.readAt;
  if (!was.length && (before.published ?? null) === (next.published ?? null)) {
    return { since, ...(before.earlier ? { earlier: before.earlier } : {}) };
  }
  return { since: next.readAt, earlier: [{ readAt: since, published: before.published ?? null, was }, ...(before.earlier ?? [])].slice(0, MOST) };
}

/** The series as Lyra held it at an instant, with when that reading was made. Null when nothing had been read by then. */
export function asHeldAt(copy: DatedSeries, atMs: number): Pick<DatedSeries, 'readAt' | 'published' | 'observations'> | null {
  if (!Number.isFinite(atMs)) return null;
  const { observations, published } = copy;
  if (capturedAt(copy.readAt) <= atMs) return { readAt: copy.readAt, published, observations };
  if (copy.since && capturedAt(copy.since) <= atMs) return { readAt: copy.since, published, observations };
  const run = byPeriod(observations);
  for (const vintage of copy.earlier ?? []) {
    for (const { period, value, status } of vintage.was) {
      if (value === undefined) run.delete(period);
      else run.set(period, { period, value, ...(status ? { status } : {}) });
    }
    if (capturedAt(vintage.readAt) <= atMs) {
      const held = [...run.values()].sort((a, b) => (a.period < b.period ? -1 : 1));
      return held.length ? { readAt: vintage.readAt, published: vintage.published, observations: held } : null;
    }
  }
  return null;
}
