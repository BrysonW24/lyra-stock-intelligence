/**
 * The monthly job that runs the forward test of the company ranking (forward-test.ts): every saved day, the kept prices
 * and the final values of companies that were bought or failed, joined once for each of the three horizons.
 *
 * It only reads. The saved days can never be changed and a price stands after ten days, so the same reading can be
 * worked out again at any time, and nothing is stored here.
 *
 * OFF with the daily save (FACTOR_DAYS_ENABLED): with no day kept there is nothing to test.
 *
 * ALL OR NOTHING. A store that did not answer whole gives `not-read` and no verdict: a test on part of the days, or with
 * some closes missing, could read better or worse than the truth.
 */
import { endedListing } from '@/lib/ended-listings';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { fetchAllRows } from '@/lib/supabase/paging';
import { assessmentsFor, type Corrections, type FactorDayRow } from './assessment-rows';
import { challenge, type Challenge } from './challenger';
import { HORIZONS, RULES_VERSION, factorDaysOn } from './factor-day';
import { READINGS, forwardTest, type ForwardTest, type ForwardVerdict, type Prices } from './forward-test';
import { forwardTestWords } from './forward-test-words';
import { pricesFrom, type CloseRow, type ReadToRow, type ShareEventRow } from './test-prices';
import { hasPredictionSnapshot } from './prediction-snapshot';

/** One horizon's reading. Counts and labels only: the job's log is public. */
export interface HorizonReading {
  horizon: ForwardTest['horizon'];
  verdict: ForwardVerdict;
  headline: string;
  /** The first day tested under the present rules, or null when none is saved. */
  from: string | null;
  /** Separate periods that are over, and how many the first reading takes. */
  periods: number;
  firstReadingAt: number;
  /** The reading the verdict rests on, or null before the first. */
  readAt: number | null;
  notCounted: ForwardTest['tested']['notCounted'];
  leftOut: ForwardTest['leftOut'];
  /** The order it is tested against (challenger.ts). A candidate changes nothing here: the owner decides. */
  challenger: Omit<Challenge, 'overRanking'>;
}

export type ForwardTestRun =
  | { status: 'off' }
  /** The stores answered, and no day has been saved yet. */
  | { status: 'none-saved' }
  | { status: 'no-database' }
  /** `detail` names the store. */
  | { status: 'not-read'; detail: string }
  /** Days are saved and an exchange has no complete closes, so no period can ever finish. */
  | { status: 'no-prices'; detail: string }
  /** `corrections` are the saved days' later rows: those known in time and read, and those left out. */
  | { status: 'read'; rules: string; readTo: string; corrections: Corrections; readings: HorizonReading[] };

export interface ForwardTestDeps {
  db: SupabaseLike | null;
  on?: boolean;
}

/** Six hundred companies for three years is about 450 pages. */
const PAGES = { maxPages: 2000, atOnce: 6 };

/** Null when the store did not answer whole. Ordered by its key, so no row is met twice or missed between pages. */
async function everyRow<T>(db: SupabaseLike, table: string, columns: string, key: readonly string[]): Promise<T[] | null> {
  try {
    const { rows, complete } = await fetchAllRows<T>(
      (from, to) => key.reduce((query, column) => query.order(column), db.from(table).select(columns)).range(from, to),
      PAGES,
    );
    return complete ? rows : null;
  } catch {
    return null;
  }
}

/** What a share was worth when its company was bought or failed. Null when nobody has read it from a notice. */
const finalValue: Prices['finalValue'] = (symbol) => {
  const listing = endedListing(symbol);
  return listing?.final ? { worth: listing.final.worth, on: listing.ended } : null;
};

function readingOf(test: ForwardTest, { name, verdict: standing, from, periods, readAt: challengerReadAt }: Challenge): HorizonReading {
  const { verdict, separate, readAt, notCounted } = test.tested;
  return {
    horizon: test.horizon,
    verdict,
    headline: forwardTestWords(test).headline,
    from: test.from,
    periods: separate.length,
    firstReadingAt: READINGS[0].periods,
    readAt,
    notCounted,
    leftOut: test.leftOut,
    challenger: { name, verdict: standing, from, periods, readAt: challengerReadAt },
  };
}

export async function runForwardTest({ db, on = factorDaysOn() }: ForwardTestDeps): Promise<ForwardTestRun> {
  if (!on) return { status: 'off' };
  if (!db) return { status: 'no-database' };
  const days = await everyRow<FactorDayRow>(db, 'ranking_factor_days', 'day,symbol,revision,factor_values,figures,rules_version,saved_at', ['day', 'symbol', 'revision']);
  if (!days) return { status: 'not-read', detail: 'saved days' };
  if (days.length === 0) return { status: 'none-saved' };
  if (days.some((row) => row.rules_version === RULES_VERSION && !hasPredictionSnapshot(row.figures))) {
    return { status: 'not-read', detail: 'frozen predictions' };
  }
  const readTo = await everyRow<ReadToRow>(db, 'price_read_to', 'exchange,day', ['exchange']);
  if (!readTo) return { status: 'not-read', detail: 'price dates' };
  const unread = (['US', 'ASX'] as const).filter((exchange) => !readTo.some((row) => row.exchange === exchange));
  if (unread.length > 0) return { status: 'no-prices', detail: unread.join(' and ') };
  const closes = await everyRow<CloseRow>(db, 'price_closes', 'symbol,day,close', ['symbol', 'day']);
  if (!closes) return { status: 'not-read', detail: 'closes' };
  const events = await everyRow<ShareEventRow>(db, 'share_events', 'symbol,day,kind,value', ['symbol', 'day', 'kind']);
  if (!events) return { status: 'not-read', detail: 'splits' };
  const prices = pricesFrom({ closes, events, readTo, finalValue });
  const scored = HORIZONS.map((horizon) => ({ horizon, ...assessmentsFor(days, horizon) }));
  return {
    status: 'read',
    rules: RULES_VERSION,
    readTo: prices.readTo,
    // The same saved rows on every horizon, so one count says it for all three.
    corrections: scored[0]!.corrections,
    readings: scored.map(({ horizon, assessments }) => readingOf(forwardTest(assessments, horizon, RULES_VERSION, prices), challenge(days, horizon, RULES_VERSION, prices))),
  };
}

/**
 * Green while there is nothing to decide. Red when the test could not be run, and when a horizon is behind: that is the
 * failed reading of lyra-evals/MODEL-REGISTRY.md, and it waits on the owner.
 */
export const needsNobody = (run: ForwardTestRun): boolean =>
  run.status === 'off' || run.status === 'none-saved' || (run.status === 'read' && run.readings.every((reading) => reading.verdict !== 'behind'));
