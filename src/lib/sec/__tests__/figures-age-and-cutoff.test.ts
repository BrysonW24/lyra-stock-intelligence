/** Which yearly figures count on a day: none filed after it, none too old to be the latest, and none kept past their week. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/cache', () => {
  const cacheGet = async (key: string) => store.get(key) ?? null;
  return { cacheGet, cacheGetOrThrow: cacheGet, cacheSet: async (key: string, value: unknown) => void store.set(key, structuredClone(value)) };
});

import { SCANNED_NAMES } from '../names';
import { parseCompanyFacts, type CompanyFacts, type FactRow } from '../parse';
import { keptCompanies, keptYearly, readSecCompany, readSecFundamentals } from '../read';

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const row = (val: number, more: Partial<FactRow> = {}): FactRow => ({ start: '2025-01-01', end: '2025-12-31', val, filed: '2026-02-03', form: '10-K', fp: 'FY', ...more });
const before = (val: number, more: Partial<FactRow> = {}) => row(val, { start: '2024-01-01', end: '2024-12-31', filed: '2025-02-03', ...more });
const sales = (...rows: FactRow[]): CompanyFacts => ({ facts: { 'us-gaap': { Revenues: { units: { USD: rows } } } } });

describe('a view of an earlier day', () => {
  const amended = sales(before(1000), row(1200), row(900, { filed: '2026-05-10', form: '10-K/A' }));

  it('gives the figure first filed until the amendment is filed, then the amended one', () => {
    expect(parseCompanyFacts(amended, at('2026-03-01'))).toMatchObject({ revenue: 1200, filed: '2026-02-03', form: '10-K' });
    expect(parseCompanyFacts(amended, at('2026-03-01'))!.revenueGrowth).toBeCloseTo(20);
    expect(parseCompanyFacts(amended, at('2026-05-09'))).toMatchObject({ revenue: 1200 });
    expect(parseCompanyFacts(amended, at('2026-05-10'))).toMatchObject({ revenue: 900, filed: '2026-05-10', form: '10-K/A' });
    expect(parseCompanyFacts(amended, at('2026-05-10'))!.revenueGrowth).toBeCloseTo(-10);
  });

  it('does not know a year before its report is filed', () => {
    expect(parseCompanyFacts(amended, at('2026-01-15'))).toMatchObject({ periodEnd: '2024-12-31', revenue: 1000, revenueGrowth: null });
    expect(parseCompanyFacts(sales(row(1200)), at('2026-01-15'))).toBeNull();
  });

  it('leaves the file it was given as it was', () => {
    const copy = structuredClone(amended);
    parseCompanyFacts(amended, at('2026-03-01'));
    expect(amended).toEqual(copy);
  });
});

describe('figures kept from an earlier read', () => {
  const [FIRST, SECOND] = SCANNED_NAMES.map(([symbol]) => symbol) as [string, string];
  const NOW = at('2026-12-07');
  const reading = (periodEnd: string, days: number) => ({ readAt: new Date(NOW - days * DAY).toISOString(), cik: 11, figures: { periodEnd, filed: periodEnd, form: '10-K', revenue: 1000 } });
  const silent = vi.fn(async () => new Response('', { status: 503 }));
  const board = (value: Record<string, unknown>) => store.set('sec:fundamentals:v1', value);
  const rowOf = async (symbol: string) => (await readSecFundamentals({ nowMs: NOW, fetchImpl: silent, spacingMs: 0 })).rows.find((entry) => entry.symbol === symbol)!;

  beforeEach(() => store.clear());

  it('keeps last week\'s reading when SEC does not answer', async () => {
    board({ [FIRST]: reading('2025-12-31', 6) });
    expect(await rowOf(FIRST)).toMatchObject({ state: 'ok', figures: { revenue: 1000 } });
    expect((await readSecCompany(FIRST, { nowMs: NOW, fetchImpl: silent }))!.state).toBe('ok');
    expect((await keptCompanies([FIRST], NOW))[FIRST]?.figures).toBeTruthy();
    expect((await keptYearly(FIRST, NOW)).own?.figures).toBeTruthy();
  });

  it('drops one kept longer than a week, though the list around it was saved since', async () => {
    board({ [FIRST]: reading('2025-12-31', 8), [SECOND]: reading('2025-12-31', 0) });
    expect((await rowOf(FIRST)).state).toBe('failed');
    expect((await rowOf(SECOND)).state).toBe('ok');
    board({ [FIRST]: reading('2025-12-31', 8), [SECOND]: reading('2025-12-31', 0) });
    expect((await readSecCompany(FIRST, { nowMs: NOW, fetchImpl: silent }))!.state).toBe('failed');
    expect(await keptCompanies([FIRST], NOW)).toEqual({ [FIRST]: undefined });
    const yearly = await keptYearly(FIRST, NOW);
    expect(yearly.own).toBeNull();
    expect(Object.keys(yearly.all)).toEqual([SECOND]);
  });

  it('gives no figures for a year too old to be the latest, on every path that reads what is kept', async () => {
    // Read this morning, but for a year that ended more than 550 days ago: a new read would refuse it.
    board({ [FIRST]: reading('2025-05-31', 0) });
    expect((await rowOf(FIRST)).state).toBe('none');
    expect((await readSecCompany(FIRST, { nowMs: NOW, fetchImpl: silent }))!.state).toBe('none');
    expect((await keptCompanies([FIRST], NOW))[FIRST]).toMatchObject({ cik: 11, figures: null });
    const yearly = await keptYearly(FIRST, NOW);
    expect(yearly.own?.figures).toBeNull();
    expect(yearly.all[FIRST]?.figures).toBeNull();
  });
});
