/** Made-up companies only. The writer here is a stand-in that keeps the first assessment of a day, as the database does. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { HORIZONS, RULES_VERSION, factorDaysOn, isQuiet, saveFactorDay, type FactorDay, type FactorDayDeps, type NotSaved } from '../factor-day';
import type { StoredFactors } from '../factors';
import type { saveFactors } from '../save-factors';

/** 9:50pm on Wednesday 30 December 2026 in New York, the job's first try, already the 31st in Greenwich. The close was 4pm, and the last hourly bar started at 3:30pm. */
const NOW = new Date('2026-12-31T02:50:00Z');
/** 10:42pm in New York, the second try. */
const SECOND = new Date('2026-12-31T03:42:00Z');
const DAY = '2026-12-30';
const CLOSING_BAR = '2026-12-30T20:30:00.000Z';
const SYMBOLS = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'];

const scoresOf = (scored_day: string, symbols = SYMBOLS) => symbols.map((symbol, i) => ({ symbol, scored_day, score: 10 * (i + 1) }));
/** One figure of a company outside the scan, with no numbers in it: it says only when the fundamentals worker last read. */
const figureReadAt = (read_at: string | null) => [{ symbol: 'ZZZ', snapshot_date: '2026-12-30', read_at, revenue_growth_yoy: null, operating_margin: null }];
/** Every store answered, only the scores hold anything, and the evening's figures landed at 5:16pm in New York. */
const stored = (more: Partial<StoredFactors> = {}): StoredFactors => ({
  symbols: SYMBOLS, scores: scoresOf(DAY), company: figureReadAt('2026-12-30T22:16:00Z'), funds: [], insiders: [], research: [], sessions: new Map(), news: [], industries: [], closes: [], ...more,
});

/** Reads go through `read`, never through this. */
const DB: SupabaseLike = { from: () => { throw new Error('not read in a test'); } };

function writer() {
  const days = new Map<string, Set<string>>();
  const calls: { symbols: string[]; options: Parameters<typeof saveFactors>[1] }[] = [];
  const save: typeof saveFactors = async (companies, options) => {
    calls.push({ symbols: companies.map((company) => company.symbol), options });
    const held = days.get(DAY) ?? new Set<string>();
    days.set(DAY, held);
    const fresh = companies.filter((company) => !held.has(company.symbol));
    for (const company of fresh) held.add(company.symbol);
    return { status: 'saved', day: DAY, added: fresh.length, already: companies.length - fresh.length };
  };
  return { save, calls, days };
}

const scanAt = (barAt: string | null, status = 'current') => vi.fn(async () => ({ status, barAt }));
const reading = (answer: StoredFactors | null) => vi.fn(async () => answer);
const run = (more: Partial<FactorDayDeps> = {}) =>
  saveFactorDay({ now: NOW, on: true, db: DB, scan: scanAt(CLOSING_BAR), read: reading(stored()), save: writer().save, held: async () => 0, ...more });
const notSaved = (reason: NotSaved, detail?: string, day: string = DAY): FactorDay =>
  ({ status: 'not-saved', day, reason, ...(detail ? { detail } : {}) });

afterEach(() => vi.unstubAllEnvs());

describe('the switch', () => {
  it('is off unless FACTOR_DAYS_ENABLED is exactly 1', () => {
    vi.stubEnv('FACTOR_DAYS_ENABLED', '');
    expect(factorDaysOn()).toBe(false);
    vi.stubEnv('FACTOR_DAYS_ENABLED', 'true');
    expect(factorDaysOn()).toBe(false);
    vi.stubEnv('FACTOR_DAYS_ENABLED', '1');
    expect(factorDaysOn()).toBe(true);
  });

  it('reads nothing and saves nothing while off', async () => {
    const [scan, read, kept] = [scanAt(CLOSING_BAR), reading(stored()), writer()];
    expect(await run({ on: false, scan, read, save: kept.save })).toEqual({ status: 'off' });
    vi.stubEnv('FACTOR_DAYS_ENABLED', '');
    expect(await saveFactorDay({ now: NOW, db: DB, scan, read, save: kept.save })).toEqual({ status: 'off' });
    expect(scan).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(kept.calls).toEqual([]);
  });
});

describe('a trading day, after the scan of the closing bar', () => {
  it('saves every company once, under the rules name, and says how many each horizon ranked', async () => {
    const kept = writer();
    const answer = await run({ save: kept.save });
    expect(answer).toMatchObject({
      status: 'saved', day: DAY, companies: 6, added: 6, already: 0,
      ranked: { recovery: 6, 'six-month': 6, 'three-year': 6 },
      measured: { technical: 6 }, unread: [],
    });
    expect(isQuiet(answer)).toBe(true);
    // No correction is ever passed: the options are these two and nothing else.
    expect(kept.calls).toEqual([{ symbols: SYMBOLS, options: { now: NOW, rulesVersion: 'factors-2 weights-1' } }]);
    expect(RULES_VERSION).toBe('factors-2 weights-1');
    expect(HORIZONS).toEqual(['recovery', 'six-month', 'three-year']);
  });

  it('run twice, changes nothing the first run saved', async () => {
    const kept = writer();
    await run({ save: kept.save });
    const again = await run({ save: kept.save, now: SECOND });
    expect(again).toMatchObject({ status: 'saved', day: DAY, companies: 6, added: 0, already: 6 });
    expect([...kept.days.keys()]).toEqual([DAY]);
    expect(kept.days.get(DAY)?.size).toBe(6);
    expect(kept.calls.every((call) => !('correction' in call.options))).toBe(true);
  });

  it('adds only the companies the first run lacked', async () => {
    const kept = writer();
    await run({ save: kept.save, read: reading(stored()) });
    const more = [...SYMBOLS, 'GGG'];
    const again = await run({ save: kept.save, read: reading(stored({ symbols: more, scores: scoresOf(DAY, more) })) });
    expect(again).toMatchObject({ status: 'saved', companies: 7, added: 1, already: 6 });
  });
});

describe('a day that must not be saved', () => {
  it('saves nothing from a scan that failed, covered only some names, or stopped at an earlier bar, and says which', async () => {
    const scans: [string, string | null][] = [
      ['failed', null], ['partial', null], ['missing', null], ['invalid', null], ['sample', null],
      ['delayed', '2026-12-30T19:30:00.000Z'], ['stale', '2026-12-29T20:30:00.000Z'],
    ];
    for (const [status, barAt] of scans) {
      const [read, kept] = [reading(stored()), writer()];
      const answer = await run({ scan: scanAt(barAt, status), read, save: kept.save });
      expect(answer).toEqual(notSaved('scan-not-complete', barAt ? `${status}, last complete bar ${barAt}` : status));
      expect(isQuiet(answer)).toBe(false);
      expect(read).not.toHaveBeenCalled();
      expect(kept.calls).toEqual([]);
    }
  });

  it('saves nothing when the scan could not be asked about', async () => {
    const kept = writer();
    const scan = vi.fn(async (): Promise<{ status: string; barAt: string | null }> => { throw new Error('down'); });
    expect(await run({ scan, save: kept.save })).toEqual(notSaved('scan-not-complete', 'not-read'));
    expect(kept.calls).toEqual([]);
  });

  it('before the last try, saves nothing when a store did not answer, and names the stores', async () => {
    const kept = writer();
    expect(await run({ read: reading(stored({ news: null, closes: null })), save: kept.save })).toEqual(notSaved('partial-read', 'news closes'));
    expect(await run({ read: reading(stored({ sessions: null })), save: kept.save })).toEqual(notSaved('partial-read', 'sessions'));
    expect(kept.calls).toEqual([]);
  });

  it('on the last try, saves the day with that factor not read, and names the store', async () => {
    const kept = writer();
    const answer = await run({ lastTry: true, read: reading(stored({ news: null })), save: kept.save });
    expect(answer).toMatchObject({ status: 'saved', companies: 6, added: 6, unread: ['news'], measured: { technical: 6, news: 0 } });
    expect(kept.calls).toHaveLength(1);
  });

  it('never saves without the scores or the list of companies, on the last try too', async () => {
    const kept = writer();
    expect(await run({ lastTry: true, read: reading(stored({ scores: null, news: null })), save: kept.save })).toEqual(notSaved('partial-read', 'scores news'));
    expect(await run({ lastTry: true, read: reading(null), save: kept.save })).toEqual(notSaved('not-read'));
    const failing = vi.fn(async (): Promise<StoredFactors | null> => { throw new Error('down'); });
    expect(await run({ lastTry: true, read: failing, save: kept.save })).toEqual(notSaved('not-read'));
    expect(kept.calls).toEqual([]);
  });

  it("before the last try, waits for the evening's company figures, and half an hour more for the run to finish", async () => {
    const kept = writer();
    // None held, one with no stamp, one read at 3:10pm in New York, before the 4pm close, and one read five minutes ago.
    for (const company of [[], figureReadAt(null), figureReadAt('2026-12-30T20:10:00Z'), figureReadAt('2026-12-31T02:45:00Z')]) {
      const answer = await run({ read: reading(stored({ company })), save: kept.save });
      expect(answer).toEqual(notSaved('evening-not-in'));
      expect(isQuiet(answer)).toBe(false);
    }
    expect(kept.calls).toEqual([]);
    // A figure read at the close itself is of the evening, and so is one read exactly half an hour ago.
    expect(await run({ read: reading(stored({ company: figureReadAt('2026-12-30T21:00:00Z') })), save: kept.save })).toMatchObject({ status: 'saved', added: 6 });
    expect(await run({ read: reading(stored({ company: figureReadAt('2026-12-31T02:20:00Z') })), save: writer().save })).toMatchObject({ status: 'saved', added: 6 });
  });

  it('on the last try, saves the day with the figures Lyra holds, though none was read since the close', async () => {
    const kept = writer();
    // A day not saved by midnight in New York is lost.
    const late = { lastTry: true, now: SECOND, save: kept.save };
    expect(await run({ ...late, read: reading(stored({ company: figureReadAt('2026-12-30T20:10:00Z') })) })).toMatchObject({ status: 'saved', day: DAY, companies: 6, added: 6, unread: [] });
    expect(await run({ ...late, read: reading(stored({ company: [] })) })).toMatchObject({ status: 'saved', added: 0, already: 6 });
  });

  it('is green when the evening is not in and an earlier run kept the day', async () => {
    const answer = await run({ read: reading(stored({ company: [] })), held: async () => 6 });
    expect(answer).toEqual({ status: 'held', day: DAY, companies: 6, reason: 'evening-not-in' });
    expect(isQuiet(answer)).toBe(true);
  });

  it('saves nothing when no score in the factors is of the day', async () => {
    const kept = writer();
    const yesterday = reading(stored({ scores: scoresOf('2026-12-29') }));
    expect(await run({ read: yesterday, save: kept.save })).toEqual(notSaved('scores-not-of-the-day', '0 of 6'));
    expect(await run({ read: yesterday, save: kept.save, lastTry: true, now: SECOND })).toEqual(notSaved('scores-not-of-the-day', '0 of 6'));
    // The store answered, and holds no score at all.
    expect(await run({ read: reading(stored({ scores: [] })), save: kept.save, lastTry: true, now: SECOND })).toEqual(notSaved('scores-not-of-the-day', '0 of 6'));
    expect(kept.calls).toEqual([]);
  });

  it('before the last try, waits for a company with no score of the day, and on it saves that company under its older day', async () => {
    const seen: Parameters<typeof saveFactors>[0][] = [];
    const save: typeof saveFactors = async (companies) => {
      seen.push(companies);
      return { status: 'saved', day: DAY, added: companies.length, already: 0 };
    };
    const names = [...SYMBOLS, 'GGG'];
    // GGG was behind on the 30th, so that day's row holds no score, and its last one is the 29th's.
    const read = reading(stored({ symbols: names, scores: [...scoresOf(DAY), { symbol: 'GGG', scored_day: '2026-12-29', score: null }, { symbol: 'GGG', scored_day: '2026-12-29', score: 70 }] }));
    const first = await run({ read, save });
    expect(first).toEqual(notSaved('scores-not-of-the-day', '6 of 7'));
    expect(isQuiet(first)).toBe(false);
    expect(seen).toEqual([]);
    expect(await run({ read, save, lastTry: true, now: SECOND })).toMatchObject({ status: 'saved', companies: 7, added: 7, measured: { technical: 7 } });
    expect(seen[0]!.map((company) => company.readings[0]!.asOf)).toEqual([...SYMBOLS.map(() => DAY), '2026-12-29']);
  });

  it('saves nothing when a horizon can rank nobody', async () => {
    const kept = writer();
    // Five companies are too few to place one against the others, so none has a value.
    const five = SYMBOLS.slice(0, 5);
    const answer = await run({ read: reading(stored({ symbols: five, scores: scoresOf(DAY, five) })), save: kept.save });
    expect(answer).toEqual(notSaved('nothing-ranked', 'recovery six-month three-year'));
    expect(kept.calls).toEqual([]);
  });

  it('saves nothing with no companies or no database', async () => {
    const [read, kept] = [reading(stored()), writer()];
    expect(await run({ read: reading(stored({ symbols: [], scores: [] })), save: kept.save })).toEqual(notSaved('no-companies'));
    expect(await run({ db: null, read, save: kept.save })).toEqual(notSaved('no-database'));
    expect(read).not.toHaveBeenCalled();
    expect(kept.calls).toEqual([]);
  });

  it('is quiet on a weekend or a market holiday, and asks nothing', async () => {
    for (const [now, day] of [['2027-01-02T22:30:00Z', '2027-01-02'], ['2026-12-25T22:30:00Z', '2026-12-25']] as const) {
      const [scan, kept] = [scanAt(CLOSING_BAR), writer()];
      const answer = await run({ now: new Date(now), scan, save: kept.save });
      expect(answer).toEqual(notSaved('not-a-trading-day', undefined, day));
      expect(isQuiet(answer)).toBe(true);
      expect(scan).not.toHaveBeenCalled();
      expect(kept.calls).toEqual([]);
    }
  });

  it('does not run before the close', async () => {
    const scan = scanAt(CLOSING_BAR);
    const answer = await run({ now: new Date('2026-12-30T20:59:00Z'), scan });
    expect(answer).toEqual(notSaved('before-the-close'));
    expect(isQuiet(answer)).toBe(false);
    expect(scan).not.toHaveBeenCalled();
  });
});

describe('a run that cannot save, on a day an earlier run kept', () => {
  it('says the day is held and why it added nothing, and is green', async () => {
    const kept = writer();
    await run({ save: kept.save });
    const held = vi.fn(async () => kept.days.get(DAY)?.size ?? 0);
    const answer = await run({ now: SECOND, lastTry: true, scan: scanAt(null, 'failed'), save: kept.save, held });
    expect(answer).toEqual({ status: 'held', day: DAY, companies: 6, reason: 'scan-not-complete', detail: 'failed' });
    expect(isQuiet(answer)).toBe(true);
    expect(held).toHaveBeenCalledWith(DB, DAY);
    expect(kept.calls).toHaveLength(1);
  });

  it('says so for an unread store, unread scores and a save that failed too', async () => {
    const held = async () => 6;
    expect(await run({ read: reading(stored({ news: null })), held })).toMatchObject({ status: 'held', reason: 'partial-read', detail: 'news' });
    expect(await run({ read: reading(null), held })).toMatchObject({ status: 'held', reason: 'not-read' });
    expect(await run({ save: async () => ({ status: 'failed', reason: 'unreachable' }), held })).toMatchObject({ status: 'held', reason: 'save-failed', detail: 'unreachable' });
  });

  it('stays red when the day is not held, or that could not be found out', async () => {
    const scan = scanAt(null, 'failed');
    const red = notSaved('scan-not-complete', 'failed');
    expect(await run({ scan, held: async () => 0 })).toEqual(red);
    expect(await run({ scan, held: async () => null })).toEqual(red);
    expect(await run({ scan, held: async () => { throw new Error('down'); } })).toEqual(red);
    // With nothing injected, the saved days themselves are asked. This stand-in database refuses every read.
    expect(await saveFactorDay({ now: NOW, on: true, db: DB, scan, read: reading(stored()), save: writer().save })).toEqual(red);
  });

  it('does not ask where no earlier run can have kept the day', async () => {
    const held = vi.fn(async () => 6);
    expect(await run({ now: new Date('2026-12-30T20:59:00Z'), held })).toEqual(notSaved('before-the-close'));
    expect(await run({ now: new Date('2027-01-02T22:30:00Z'), held })).toEqual(notSaved('not-a-trading-day', undefined, '2027-01-02'));
    expect(await run({ db: null, held })).toEqual(notSaved('no-database'));
    expect(await run({ save: async () => ({ status: 'not-applied' }), held })).toEqual(notSaved('not-applied'));
    expect(await run({ on: false, held })).toEqual({ status: 'off' });
    expect(held).not.toHaveBeenCalled();
  });
});

describe('what the writer says', () => {
  it('is passed on, and a save that did not happen is never called saved', async () => {
    const saying = (answer: Awaited<ReturnType<typeof saveFactors>>): typeof saveFactors => async () => answer;
    expect(await run({ save: saying({ status: 'not-applied' }) })).toEqual(notSaved('not-applied'));
    expect(await run({ save: saying({ status: 'no-database' }) })).toEqual(notSaved('no-database'));
    expect(await run({ save: saying({ status: 'nothing-to-save' }) })).toEqual(notSaved('no-companies'));
    const failed = await run({ save: saying({ status: 'failed', reason: '23514' }) });
    expect(failed).toEqual(notSaved('save-failed', '23514'));
    expect(isQuiet(failed)).toBe(false);
  });
});
