/** After SEC refuses, opening one company asks it nothing for ten minutes: the page shows what was last read, or says it was not read. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheGetOrThrow: async (key: string) => store.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => {
    store.set(key, structuredClone(value));
    return true;
  },
}));

import { SCANNED_NAMES } from '../names';
import { keptQuarters, readCompanyMoney, readSecCompany, refreshQuarters } from '../read';

const NOW = Date.parse('2026-12-07T00:00:00Z');
const DAY = 86_400_000;
const SCANNED = SCANNED_NAMES[0]![0];
const TICKERS = { 0: { cik_str: 1, ticker: 'AAA' }, 1: { cik_str: 2, ticker: 'BBB' }, 2: { cik_str: 3, ticker: SCANNED } };
const FACTS = { facts: { 'us-gaap': { Revenues: { units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 1000, filed: '2026-02-03', form: '10-K', fp: 'FY' }] } } } } };
const sec = (status = 200) =>
  vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    const at = String(url);
    if (at.endsWith('company_tickers.json')) return Response.json(TICKERS);
    return Response.json({ cik: Number(at.match(/CIK0*(\d+)\.json/)?.[1]), ...FACTS }, { status });
  });
/** The rest is over: its note has lapsed. */
const restOver = () => store.delete('sec:refused:v1');

beforeEach(() => store.clear());

describe('one company, after SEC refused another', () => {
  it.each([403, 429])('asks nothing after a %i and says it was not read, then asks once the rest is over', async (status) => {
    expect((await readSecCompany('AAA', { nowMs: NOW, fetchImpl: sec(status) }))!.state).toBe('failed');
    const next = sec();
    expect((await readSecCompany('BBB', { nowMs: NOW, fetchImpl: next }))!.state).toBe('failed');
    expect(await readCompanyMoney('BBB', { nowMs: NOW, fetchImpl: next })).toEqual({ state: 'failed', symbol: 'BBB' });
    expect(next).not.toHaveBeenCalled();
    restOver();
    expect((await readSecCompany('BBB', { nowMs: NOW, fetchImpl: next }))!.state).toBe('ok');
  });

  it('shows the last figures under their own day while it rests', async () => {
    await readSecCompany('BBB', { nowMs: NOW - 2 * DAY, fetchImpl: sec() });
    await readSecCompany('AAA', { nowMs: NOW, fetchImpl: sec(429) });
    const next = sec();
    expect(await readSecCompany('BBB', { nowMs: NOW, fetchImpl: next })).toMatchObject({ state: 'ok', readAt: new Date(NOW - 2 * DAY).toISOString(), figures: { revenue: 1000 } });
    expect(next).not.toHaveBeenCalled();
  });

  it('does not rest after an answer that is not a refusal', async () => {
    await readSecCompany('AAA', { nowMs: NOW, fetchImpl: sec(503) });
    expect((await readSecCompany('BBB', { nowMs: NOW, fetchImpl: sec() }))!.state).toBe('ok');
  });

  it('leaves a company its turn when its results were due during the rest', async () => {
    await readSecCompany('AAA', { nowMs: NOW, fetchImpl: sec(429) });
    const next = sec();
    await refreshQuarters(SCANNED, { nowMs: NOW, fetchImpl: next });
    expect(next).not.toHaveBeenCalled();
    restOver();
    await refreshQuarters(SCANNED, { nowMs: NOW, fetchImpl: next });
    expect(next).toHaveBeenCalled();
    expect(await keptQuarters(SCANNED)).not.toBeNull();
  });
});
