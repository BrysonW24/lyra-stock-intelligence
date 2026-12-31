import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { insiderLine } from '@/lib/ticker-more';
import { getInsiderFilings, getInsiderFilingsKept } from '../insider-filings';

/** A scan reads at most six filings a name. What it left out rides along, so the row never reads as all of them. */
const mocks = vi.hoisted(() => ({ rows: vi.fn(), sec: vi.fn(), kept: vi.fn() }));
vi.mock('@/lib/supabase/server', () => {
  const query = { select: () => query, eq: () => query, order: () => query, limit: () => mocks.rows() };
  return { createSupabaseServerClient: async () => ({ from: () => query }) };
});
vi.mock('@/lib/sec/form4', () => ({ readForm4FromSec: mocks.sec, keptForm4Read: mocks.kept }));

const filing = { filed: '2026-12-05', url: 'https://www.sec.gov/a', read_at: null, transactions: [{ date: '2026-12-01', side: 'sell', shares: 100, price_usd: 120, value_usd: 12000 }] };
const stored = (payload: Record<string, unknown>) => mocks.rows.mockResolvedValue({ data: [{ predicted_at: '2026-12-12T02:00:00Z', payload: { insider_filings: [filing], ...payload } }], error: null });

// The scans below were saved on 12 Dec: read three days later, they are recent.
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T00:00:00Z') }); });
afterEach(() => { vi.useRealTimers(); });

describe('the scan\'s stored insider read', () => {
  it('cut short: the closed row and the open panel both get the count, without asking SEC', async () => {
    stored({ insider_filings_not_read: 2 });
    const kept = await getInsiderFilingsKept('NVDA');
    expect(kept).toMatchObject({ status: 'available', origin: 'scan', notRead: 2 });
    expect(await getInsiderFilings('NVDA')).toEqual(kept);
    expect(insiderLine(kept)).toBe('1 sale found in the last 90 days. Lyra did not check 2 Form 4 filings');
    expect(mocks.sec).not.toHaveBeenCalled();
    expect(mocks.kept).not.toHaveBeenCalled();
  });

  it('names a grant the scan kept, counts it as no trade, and says how many filings it cannot speak for', async () => {
    const grant = { filed: '2026-12-05', url: 'https://www.sec.gov/b', date: '2026-12-04', code: 'A', direction: 'in', shares: 1000 };
    stored({ insider_filings_not_read: 0, insider_other: [grant, { ...grant, code: 'Q' }], insider_other_not_kept: 2 });
    const read = await getInsiderFilingsKept('NVDA');
    expect(read).toMatchObject({ other: [{ ...grant, meaning: 'Grant or award' }, { code: 'Q', meaning: null }], otherNotKept: 2 });
    expect(insiderLine(read)).toBe('1 sale in the last 90 days');
    // Kept and none there is an empty list. Stored before they were kept is no list at all.
    stored({ insider_filings_not_read: 0, insider_other: [], insider_other_not_kept: 0 });
    const none = await getInsiderFilingsKept('NVDA');
    expect(none).toMatchObject({ other: [] });
    expect(none).not.toHaveProperty('otherNotKept');
    stored({ insider_filings_not_read: 0, insider_other: null, insider_other_not_kept: null });
    expect(await getInsiderFilingsKept('NVDA')).not.toHaveProperty('other');
  });

  it('read in full, or stored before the count was kept: the row says only what was read', async () => {
    stored({ insider_filings_not_read: 0 });
    expect(insiderLine(await getInsiderFilingsKept('NVDA'))).toBe('1 sale in the last 90 days');
    for (const older of [{}, { insider_filings_not_read: null }]) {
      stored(older);
      const read = await getInsiderFilingsKept('NVDA');
      expect(read).not.toHaveProperty('notRead');
      expect(insiderLine(read)).toBe('1 sale in the last 90 days · Coverage unknown');
    }
  });
});
