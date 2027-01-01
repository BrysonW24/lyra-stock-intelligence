import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getInsiderFilings, getInsiderFilingsKept } from '../insider-filings';
import { insiderLine } from '@/lib/ticker-more';

const mocks = vi.hoisted(() => ({ rows: vi.fn(), sec: vi.fn(), kept: vi.fn() }));
vi.mock('@/lib/supabase/server', () => {
  const query = { select: () => query, eq: () => query, order: () => query, limit: () => mocks.rows() };
  return { createSupabaseServerClient: async () => ({ from: () => query }) };
});
vi.mock('@/lib/sec/form4', () => ({ readForm4FromSec: mocks.sec, keptForm4Read: mocks.kept }));

const buy = { filed: '2026-12-10', url: 'https://www.sec.gov/Archives/edgar/data/77/1/a.xml', read_at: '2026-12-11T00:00:00Z',
  transactions: [{ date: '2026-12-09', side: 'buy', shares: 2, price_usd: 10, value_usd: 20 }] };
const sell = { ...buy, url: 'https://www.sec.gov/Archives/edgar/data/77/2/b.xml',
  transactions: [{ date: '2026-12-09', side: 'sell', shares: 1, price_usd: 10, value_usd: 10 }] };
const stored = (payload: Record<string, unknown>) => mocks.rows.mockResolvedValue({ data: [{ predicted_at: '2026-12-12T00:00:00Z', payload }], error: null });

// The scans below were saved on 12 Dec: read three days later, they are recent.
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T00:00:00Z') }); });
afterEach(() => { vi.useRealTimers(); });

describe('stored Form 4 disclosure', () => {
  it('labels detailed buy and sale as partial when one capped filing was not read', async () => {
    stored({ insider_filings: [buy, sell], insider_filings_not_read: 1 });
    const read = await getInsiderFilingsKept('TEST');
    expect(read).toMatchObject({ status: 'available', origin: 'scan', notRead: 1, filings: [buy, sell] });
    expect(insiderLine(read)).toContain('did not check 1 Form 4 filing');
    expect(await getInsiderFilings('TEST')).toEqual(read);
    expect(mocks.sec).not.toHaveBeenCalled();
  });

  it('shows an untruncated buy and sale as the complete stored read', async () => {
    stored({ insider_filings: [buy, sell], insider_filings_not_read: 0 });
    const read = await getInsiderFilingsKept('TEST');
    expect(read).toMatchObject({ notRead: 0 });
    expect(insiderLine(read)).not.toContain('did not check');
  });

  it('does not turn a legacy payload with no count into an assertion of completeness', async () => {
    stored({ insider_filings: [buy, sell] });
    const read = await getInsiderFilingsKept('TEST');
    expect(read).not.toHaveProperty('notRead');
    expect(insiderLine(read)).not.toMatch(/all|complete|read in full/i);
  });

  it('falls through when a failed scan retained no details; never calls it a zero', async () => {
    stored({ insider_filings: null });
    mocks.kept.mockResolvedValue(null);
    mocks.sec.mockResolvedValue({ status: 'unavailable' });
    expect(await getInsiderFilingsKept('TEST')).toBeNull();
    expect(await getInsiderFilings('TEST')).toEqual({ status: 'unavailable' });
  });
});
