/** The yearly figures one company is set beside the others with: read from the store alone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ kept: new Map<string, unknown>(), down: false }));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.kept.get(key) ?? null,
  cacheGetOrThrow: async (key: string) => {
    if (store.down) throw new Error('the store is down');
    return store.kept.get(key) ?? null;
  },
  cacheSet: async (key: string, value: unknown) => void store.kept.set(key, structuredClone(value)),
}));

import { keptYearly, readSecCompany } from '../read';

const NOW = Date.parse('2026-12-07T00:00:00Z');
const FACTS = { facts: { 'us-gaap': { Revenues: { units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 1000, filed: '2026-02-03', form: '10-K', fp: 'FY' }] } } } } };
const sec = vi.fn(async (url: string | URL | Request) =>
  String(url).endsWith('company_tickers.json') ? Response.json({ 0: { cik_str: 7, ticker: 'ZZAA' } }) : Response.json({ cik: 7, ...FACTS }),
);
const refused = vi.fn(() => Promise.reject(new Error('this read asks no other site')));

beforeEach(() => {
  store.kept.clear();
  store.down = false;
  vi.stubGlobal('fetch', refused);
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('keptYearly', () => {
  it('has none before anything is read, and asks the SEC nothing', async () => {
    expect(await keptYearly('ZZAB')).toEqual({ own: null, all: {} });
    expect(await keptYearly('BHP.AX')).toEqual({ own: null, all: {} });
    expect(refused).not.toHaveBeenCalled();
  });

  it('gives the figures kept from the last time the company was read', async () => {
    await readSecCompany('ZZAA', { nowMs: NOW, fetchImpl: sec as unknown as typeof fetch });
    const { own } = await keptYearly('zzaa', NOW);
    expect(own).toMatchObject({ cik: 7, figures: { periodEnd: '2025-12-31', filed: '2026-02-03', revenue: 1000 } });
    expect(refused).not.toHaveBeenCalled();
  });

  it('throws when the store cannot be read, and never says none are kept', async () => {
    store.down = true;
    await expect(keptYearly('ZZAB')).rejects.toThrow('the store is down');
  });
});
