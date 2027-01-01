/**
 * The daily job that keeps the factor snapshot. Once a US trading day, after the day's scores are kept: read what
 * Lyra stores (factors.ts), work out the nine factors of every scanned company, rank them over the three horizons
 * (rank.ts) and hand the day to the writer (save-factors.ts, `ranking_factor_days`, migration 166).
 *
 * OFF unless FACTOR_DAYS_ENABLED is exactly 1. Off, nothing is read and nothing is saved.
 *
 * NOTHING IS SAVED FROM A SCAN THAT FAILED OR COVERED ONLY SOME NAMES. The writer keeps the first assessment of a day
 * for good, so a day built on such a scan would stay wrong for ever. The job saves nothing, says why, and the next
 * try that day can still save it.
 *
 * A STORE THAT DID NOT ANSWER. Before the day's last try, nothing is saved, so the next try can read it. On the last
 * try the day is saved with that factor marked not read, which is the truth of the day, and the answer names the
 * store: a day not saved by New York's midnight is lost for good. The scores are never one of these. Without them
 * nothing is saved.
 *
 * THE DAY'S SCORES. They are kept at 02:40 UTC, and again at 03:40 for any company the first read missed, so the two
 * tries come just after each. Before the last, every company must have its score of the day: the first save stands for
 * good, and would hold that company at the day before's. On the last try the day is saved when any company has one, and
 * a company without keeps its newest score under its own date. The answer counts them.
 *
 * THE SCAN is asked about all the same: its hourly closes are what the deepest fall is read from.
 *
 * THE EVENING'S COMPANY FIGURES. Nightly Maintenance goes by GitHub's clock and can start late. So before the day's last try, nothing is saved until a company figure was read since the close and at
 * least half an hour ago: one fresh figure says the evening run has started, and half an hour lets it finish. A first
 * save made too early would keep the day before's figures for good. This watches the company figures only: a
 * research run held up on its own is not seen. On the last try the day is saved with the figures Lyra holds, each
 * under its own date.
 *
 * SAFE TO RUN TWICE. The writer adds only the companies the day lacks, so a second run changes no saved row. This job
 * never passes a correction: a correction is a new row beside the first, written by hand with its reason.
 *
 * A RUN THAT COULD NOT SAVE LOOKS WHETHER THE DAY IS ALREADY HELD. When an earlier run kept it, the answer is `held`,
 * with why this run added nothing, and the job is green: "nothing was saved for the day" would be false.
 *
 * The three rankings are worked out to prove the day can be ranked. Each company's score under those rules and its
 * equal-weight shadow score are frozen with its factors; later code cannot silently change a historical prediction.
 */
import { closeOn, isTradingDayOn, nyParts } from '@/lib/market-calendar';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { FACTORS, FACTORS_VERSION, companyFactors, factorCoverage, readStoredFactors, type Factor, type StoredFactors } from './factors';
import { WEIGHTS_VERSION, rank } from './rank';
import { readFactorDay } from './read-factors';
import { saveFactors, type SavedFactors } from './save-factors';

/** The switch. Read on the server only. */
export const factorDaysOn = (): boolean => process.env.FACTOR_DAYS_ENABLED?.trim() === '1';

/** The name every saved day carries: the factor rules, then the weights. */
export const RULES_VERSION = `${FACTORS_VERSION} ${WEIGHTS_VERSION}`;

type Horizon = Parameters<typeof rank>[1];
export const HORIZONS = ['recovery', 'six-month', 'three-year'] as const satisfies readonly Horizon[];

/** Every part of the read. One that did not answer is null, and the day is not saved. */
const PARTS = ['scores', 'company', 'funds', 'insiders', 'research', 'sessions', 'news', 'industries', 'closes'] as const satisfies readonly (keyof StoredFactors)[];
type Part = (typeof PARTS)[number];

/** The last hourly bar starts half an hour before the close, on a short day too. */
const HALF_HOUR_MS = 30 * 60_000;
/** How long the evening run is given to finish once its first company figure is in: the research job's own limit. */
const EVENING_RUN_MS = 30 * 60_000;

export type NotSaved =
  /** A weekend or a US market holiday. Nothing is wrong. */
  | 'not-a-trading-day'
  | 'before-the-close'
  /** The scan of the closing bar failed, covered only some names, or has not run yet. `detail` says which. */
  | 'scan-not-complete'
  /** Not even the list of scanned companies could be read. */
  | 'not-read'
  /** Some stores did not answer, and this is not the day's last try, or the scores are among them. `detail` names them. */
  | 'partial-read'
  /** No company figure was read since the close and at least half an hour ago, and this is not the day's last try. */
  | 'evening-not-in'
  | 'no-companies'
  /** Before the last try, some company has no score of this day. On the last, none has. `detail` says how many have. */
  | 'scores-not-of-the-day'
  /** A horizon could rank no company. `detail` names it. */
  | 'nothing-ranked'
  | 'no-database'
  /** Migration 166 has not been applied. */
  | 'not-applied'
  /** The writer could not save. `detail` is its reason. Nothing is known to be saved. */
  | 'save-failed';

/** Counts and labels only: the job's log is public. */
export type FactorDay =
  | { status: 'off' }
  | {
    status: 'saved';
    /** The New York day. */
    day: string;
    companies: number;
    /** Added by this run, and held from an earlier run of the same day. */
    added: number;
    already: number;
    /** How many companies each horizon ranked. */
    ranked: Record<(typeof HORIZONS)[number], number>;
    /** How many companies have a value for each factor. */
    measured: Record<Factor, number>;
    /** The stores that did not answer on the day's last try. Their factors are saved as not read. Empty on a whole read. */
    unread: readonly Part[];
  }
  /** An earlier run kept the day for `companies` of them. This run added nothing, and `reason` says why. */
  | { status: 'held'; day: string; companies: number; reason: NotSaved; detail?: string }
  | { status: 'not-saved'; day: string; reason: NotSaved; detail?: string };

export interface FactorDayDeps {
  now: Date;
  /** The server's database client, or null when there is none. */
  db: SupabaseLike | null;
  /** The health of the hourly US scan: `barAt` is set only when every listed name has a checked score at one bar. */
  scan: () => Promise<{ status: string; barAt: string | null }>;
  /** The day's last try: a store that did not answer no longer holds the day back. */
  lastTry?: boolean;
  on?: boolean;
  read?: typeof readStoredFactors;
  save?: typeof saveFactors;
  /** How many companies the day already holds. Null when that could not be read. */
  held?: (db: SupabaseLike, day: string) => Promise<number | null>;
}

async function heldCompanies(db: SupabaseLike, day: string): Promise<number | null> {
  const kept = await readFactorDay({ day, client: db });
  if (kept.status === 'none-saved') return 0;
  return kept.status === 'read' ? kept.companies.length : null;
}

/** Reasons under which no earlier run can have kept the day, or nothing can be read to find out. */
const NEVER_HELD: ReadonlySet<NotSaved> = new Set<NotSaved>(['not-a-trading-day', 'before-the-close', 'no-database', 'not-applied']);

const UNSAVED: Record<Exclude<SavedFactors['status'], 'saved' | 'failed'>, NotSaved> = {
  'nothing-to-save': 'no-companies',
  'no-database': 'no-database',
  'not-applied': 'not-applied',
};

/** Nothing wrong happened: the job is green. Anything else is red, and its reason says why. */
export const isQuiet = (answer: FactorDay): boolean =>
  answer.status !== 'not-saved' || answer.reason === 'not-a-trading-day';

export async function saveFactorDay(deps: FactorDayDeps): Promise<FactorDay> {
  const answer = await tryToSave(deps);
  if (answer.status !== 'not-saved' || NEVER_HELD.has(answer.reason) || !deps.db) return answer;
  const companies = await (deps.held ?? heldCompanies)(deps.db, answer.day).catch(() => null);
  return companies ? { ...answer, status: 'held', companies } : answer;
}

async function tryToSave(deps: FactorDayDeps): Promise<FactorDay> {
  const { now, db, scan, lastTry = false, on = factorDaysOn(), read = readStoredFactors, save = saveFactors } = deps;
  if (!on) return { status: 'off' };

  // The writer files the day under the same New York date.
  const day = nyParts(now).date;
  const no = (reason: NotSaved, detail?: string): FactorDay => ({ status: 'not-saved', day, reason, ...(detail ? { detail } : {}) });
  if (!isTradingDayOn(day, 'US')) return no('not-a-trading-day');
  const close = closeOn(day);
  if (close > now) return no('before-the-close');

  const health = await scan().catch(() => null);
  if (!health) return no('scan-not-complete', 'not-read');
  if (!health.barAt || Date.parse(health.barAt) !== close.getTime() - HALF_HOUR_MS) {
    return no('scan-not-complete', health.barAt ? `${health.status}, last complete bar ${health.barAt}` : health.status);
  }

  if (!db) return no('no-database');
  const stored = await read(db, now).catch(() => null);
  if (!stored) return no('not-read');
  const unread = PARTS.filter((part) => stored[part] === null);
  if (unread.length && (!lastTry || unread.includes('scores'))) return no('partial-read', unread.join(' '));
  // The fundamentals worker stamps every figure it reads. One stamp since the close says the evening run has started,
  // and half an hour on it has had time to finish.
  const settled = now.getTime() - EVENING_RUN_MS;
  const eveningIn = (stored.company ?? []).some((row) => {
    const readAt = row.read_at === null ? NaN : Date.parse(row.read_at);
    return readAt >= close.getTime() && readAt <= settled;
  });
  if (!lastTry && !eveningIn) return no('evening-not-in');

  const companies = companyFactors(stored, now);
  if (!companies.length) return no('no-companies');
  const technical = FACTORS.indexOf('technical');
  const ofTheDay = companies.filter((company) => company.readings[technical]?.asOf === day).length;
  if (lastTry ? !ofTheDay : ofTheDay < companies.length) return no('scores-not-of-the-day', `${ofTheDay} of ${companies.length}`);
  const ranked = Object.fromEntries(HORIZONS.map((horizon) => [horizon, rank(companies, horizon).length])) as Record<(typeof HORIZONS)[number], number>;
  const unranked = HORIZONS.filter((horizon) => !ranked[horizon]);
  if (unranked.length) return no('nothing-ranked', unranked.join(' '));

  const saved = await save(companies, { now, rulesVersion: RULES_VERSION });
  if (saved.status === 'saved') {
    const measured = Object.fromEntries(factorCoverage(companies).map((one) => [one.factor, one.measured])) as Record<Factor, number>;
    return { status: 'saved', day: saved.day, companies: companies.length, added: saved.added, already: saved.already, ranked, measured, unread };
  }
  if (saved.status === 'failed') return no('save-failed', saved.reason);
  return no(UNSAVED[saved.status]);
}
