/** Made-up companies only. What the database itself refuses is proved in scripts/ranking-factor-days.sql. */
import { afterEach, expect, it, vi } from 'vitest';
import { saveFactors, type AssessedCompany } from '../save-factors';

const NAMES = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'];
const company = (symbol: string): AssessedCompany => ({
  symbol,
  readings: NAMES.map((factor, i) =>
    i === 0 ? { factor, value: 0, asOf: '2026-12-30', missing: null }
    : i === 1 ? { factor, value: null, asOf: '2026-11-02', missing: 'too-old' }
    : { factor, value: null, asOf: null, missing: 'not-read' }),
});
/** 6:05pm on 30 December in New York, which is already the 31st in Sydney. */
const NIGHT = new Date('2026-12-30T23:05:00Z');
const answering = (answer: { data?: unknown; error: { code?: string } | null }) => ({ rpc: vi.fn(async (_fn: string, _args: Record<string, unknown>) => answer) });

afterEach(() => vi.useRealTimers());

it('saves every factor of every company in one call, under the New York day and the version', async () => {
  const db = answering({ data: 2, error: null });
  expect(await saveFactors([company('AAA'), company('BBB')], NIGHT, db, 'v1')).toEqual({ status: 'saved', day: '2026-12-30', added: 2, already: 0 });
  expect(db.rpc).toHaveBeenCalledTimes(1);
  const [fn, args] = db.rpc.mock.calls[0]!;
  expect(fn).toBe('save_ranking_factor_day');
  expect(args).toMatchObject({ assessed_on: '2026-12-30', version: 'v1' });
  const rows = args.readings as Record<string, unknown>[];
  expect(rows).toHaveLength(18);
  // A measured nought stays nought, and a missing value keeps its reason and the day it was last true.
  expect(rows[0]).toEqual({ symbol: 'AAA', factor: 'technical', value: 0, source_day: '2026-12-30', missing: null });
  expect(rows[1]).toEqual({ symbol: 'AAA', factor: 'financial', value: null, source_day: '2026-11-02', missing: 'too-old' });
  expect(rows[17]).toEqual({ symbol: 'BBB', factor: 'downside', value: null, source_day: null, missing: 'not-read' });
});

it('names the day in New York after midnight in Greenwich', async () => {
  const db = answering({ data: 1, error: null });
  expect(await saveFactors([company('AAA')], new Date('2026-12-31T03:00:00Z'), db, 'v1')).toMatchObject({ day: '2026-12-30' });
});

it('says how many companies the day already held when a job is tried again', async () => {
  expect(await saveFactors([company('AAA'), company('BBB')], NIGHT, answering({ data: 0, error: null }), 'v1')).toMatchObject({ added: 0, already: 2 });
});

it('never calls a save that did not happen saved', async () => {
  const one = [company('AAA')];
  expect(await saveFactors([], NIGHT, answering({ data: 0, error: null }), 'v1')).toEqual({ status: 'nothing-to-save' });
  expect(await saveFactors(one, NIGHT, null, 'v1')).toEqual({ status: 'no-database' });
  expect(await saveFactors(one, NIGHT, answering({ error: { code: 'PGRST202' } }), 'v1')).toEqual({ status: 'not-applied' });
  expect(await saveFactors(one, NIGHT, answering({ error: { code: '23514' } }), 'v1')).toEqual({ status: 'failed', reason: '23514' });
  expect(await saveFactors(one, NIGHT, answering({ data: null, error: null }), 'v1')).toEqual({ status: 'failed', reason: 'no-count' });
  expect(await saveFactors(one, NIGHT, { rpc: () => Promise.reject(new Error('down')) }, 'v1')).toEqual({ status: 'failed', reason: 'unreachable' });
});

it('gives up on a database that never answers', async () => {
  vi.useFakeTimers();
  const waiting = saveFactors([company('AAA')], NIGHT, { rpc: () => new Promise<never>(() => {}) }, 'v1');
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await waiting).toEqual({ status: 'failed', reason: 'unreachable' });
});
