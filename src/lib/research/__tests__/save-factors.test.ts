/** Made-up companies only. What the database itself refuses is proved in scripts/ranking-factor-days.sql. */
import { afterEach, expect, it, vi } from 'vitest';
import { SAVED_ORDER, saveFactors, type AssessedCompany } from '../save-factors';
import { predictionSnapshot } from '../prediction-snapshot';

const READ = '2026-12-30T22:00:00Z';
const company = (symbol: string): AssessedCompany => ({
  symbol,
  readings: SAVED_ORDER.map((factor, i) => {
    const base = { factor, source: `Source of ${factor}`, figures: {}, publicOn: null };
    if (i === 0) return { ...base, value: 0, missing: null, figures: { score: 61.5 }, asOf: '2026-12-30', publicOn: '2026-12-30', readAt: READ };
    if (i === 1) return { ...base, value: null, missing: 'too-old', asOf: '2026-11-02', readAt: READ };
    return { ...base, value: null, missing: 'not-read', asOf: null, readAt: null };
  }),
});
/** 6:05pm on 30 December in New York, which is already the 31st in Sydney. */
const NIGHT = new Date('2026-12-30T23:05:00Z');
const answering = (answer: { data?: unknown; error: { code?: string } | null }) => ({ rpc: vi.fn(async (_fn: string, _args: Record<string, unknown>) => answer) });
const save = (companies: AssessedCompany[], client: Parameters<typeof saveFactors>[1]['client'], more = {}) =>
  saveFactors(companies, { now: NIGHT, rulesVersion: 'factors-1 weights-1', appVersion: 'v1', client, ...more });

afterEach(() => vi.useRealTimers());

it('saves every company in one call, one packed row each, under the New York day and both versions', async () => {
  const db = answering({ data: 2, error: null });
  expect(await save([company('AAA'), company('BBB')], db)).toEqual({ status: 'saved', day: '2026-12-30', added: 2, already: 0 });
  expect(db.rpc).toHaveBeenCalledTimes(1);
  const [fn, args] = db.rpc.mock.calls[0]!;
  expect(fn).toBe('save_ranking_factor_day');
  expect(args).toMatchObject({ assessed_on: '2026-12-30', rules: 'factors-1 weights-1', app: 'v1', why_corrected: null });
  const rows = args.companies as Record<string, unknown>[];
  expect(rows.map((row) => row.symbol)).toEqual(['AAA', 'BBB']);
  const rest = Array(7).fill(null);
  // A measured nought stays nought, and a missing value keeps its reason and the day it was last true.
  expect(rows[0]).toEqual({
    symbol: 'AAA',
    factor_values: [0, null, ...rest],
    missing: [null, 'too-old', ...Array(7).fill('not-read')],
    source_days: ['2026-12-30', '2026-11-02', ...rest],
    public_days: ['2026-12-30', null, ...rest],
    read_times: [READ, READ, ...rest],
    figures: { technical: { score: 61.5 }, __predictions: predictionSnapshot('AAA', [0, null, ...rest]) },
    sources: SAVED_ORDER.map((factor) => `Source of ${factor}`),
  });
});

it('puts each factor in its own place whatever order it came in', async () => {
  const db = answering({ data: 1, error: null });
  const given = company('AAA');
  await save([{ ...given, readings: [...given.readings].reverse() }], db);
  const [row] = db.rpc.mock.calls[0]![1].companies as { factor_values: unknown[]; sources: string[] }[];
  expect(row!.factor_values[0]).toBe(0);
  expect(row!.sources[8]).toBe('Source of downside');
});

it('saves nothing when a company lacks a factor or has one twice', async () => {
  const db = answering({ data: 1, error: null });
  const { readings } = company('AAA');
  for (const wrong of [readings.slice(1), [...readings.slice(1), readings[1]!], [...readings, readings[0]!]]) {
    expect(await save([company('BBB'), { symbol: 'AAA', readings: wrong }], db)).toEqual({ status: 'failed', reason: 'not-nine-factors' });
  }
  expect(db.rpc).not.toHaveBeenCalled();
});

it('names the day in New York after midnight in Greenwich', async () => {
  expect(await save([company('AAA')], answering({ data: 1, error: null }), { now: new Date('2026-12-31T03:00:00Z') })).toMatchObject({ day: '2026-12-30' });
});

it('sends a correction with its own day and its reason', async () => {
  const db = answering({ data: 1, error: null });
  expect(await save([company('AAA')], db, { correction: { day: '2026-12-01', why: 'made-up reason' } })).toMatchObject({ status: 'saved', day: '2026-12-01' });
  expect(db.rpc.mock.calls[0]![1]).toMatchObject({ assessed_on: '2026-12-01', why_corrected: 'made-up reason' });
});

it('says how many companies the day already held when a job is tried again', async () => {
  expect(await save([company('AAA'), company('BBB')], answering({ data: 0, error: null }))).toMatchObject({ added: 0, already: 2 });
});

it('never calls a save that did not happen saved', async () => {
  const one = [company('AAA')];
  expect(await save([], answering({ data: 0, error: null }))).toEqual({ status: 'nothing-to-save' });
  expect(await save(one, null)).toEqual({ status: 'no-database' });
  expect(await save(one, answering({ error: { code: 'PGRST202' } }))).toEqual({ status: 'not-applied' });
  expect(await save(one, answering({ error: { code: '23514' } }))).toEqual({ status: 'failed', reason: '23514' });
  expect(await save(one, answering({ data: null, error: null }))).toEqual({ status: 'failed', reason: 'no-count' });
  expect(await save(one, { rpc: () => Promise.reject(new Error('down')) })).toEqual({ status: 'failed', reason: 'unreachable' });
});

it('gives up on a database that never answers', async () => {
  vi.useFakeTimers();
  const waiting = save([company('AAA')], { rpc: () => new Promise<never>(() => {}) });
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await waiting).toEqual({ status: 'failed', reason: 'unreachable' });
});
