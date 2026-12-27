// @vitest-environment jsdom
/** Stored data shows no figure it does not hold, and names whose figures it shows. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/data',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => Promise.resolve(null) }));

import { StoredDataView } from '@/components/data/StoredDataView';
import { STORED_TABLES, type StoredTableData } from '@/lib/stored-tables';

afterEach(cleanup);
const [events, risks, fundamentals, valuation] = STORED_TABLES;
const empty = (spec: StoredTableData['spec']): StoredTableData => ({ spec, rows: [], readAt: null, unavailable: false });
const event = (extra: Record<string, unknown>) => ({ session_date: '2026-12-11', subject: 'NAMEA', region: 'US', direction: 'up', kind: 'name_move', move_pct: 2, detected_at: '2026-12-11T01:00:00Z', ...extra });

describe('Market events', () => {
  it('shows no figure and no bar, not 0%, for a coming date, which has no move stored', () => {
    const tables = [{ spec: events!, rows: [event({ subject: 'NAMEB', kind: 'scheduled', move_pct: null, session_date: '2027-01-20' })], readAt: null, unavailable: false }, empty(risks!), empty(fundamentals!), empty(valuation!)];
    const { container } = render(<StoredDataView tables={tables} zone="UTC" />);
    expect(container.textContent).not.toContain('0%');
    const row = screen.getByRole('region', { name: 'Market events, coming dates' }).querySelector('li')!;
    expect(row.textContent).toBe('NAMEBComing date · Wed 20 Jan');
    expect(row.querySelector('[data-range-bar]')).toBeNull();
  });

  it('names the newest day something happened, never a coming date stored under a future day', () => {
    const tables = [{ spec: events!, rows: [event({}), event({ subject: 'NAMEB', kind: 'scheduled', move_pct: null, session_date: '2027-01-20' })], readAt: null, unavailable: false }, empty(risks!), empty(fundamentals!), empty(valuation!)];
    const { container } = render(<StoredDataView tables={tables} zone="UTC" />);
    const fresh = screen.getByRole('region', { name: 'The newest row in each table' });
    expect(fresh.textContent).toContain('11 Dec');
    expect(fresh.textContent).not.toContain('20 Jan');
    // The day that happened leads the list, and what is coming follows it.
    expect([...container.querySelectorAll('h2')].map((head) => head.textContent).slice(-2)).toEqual(['Market events, Fri 11 Dec', 'Market events, coming dates']);
  });
});

describe('Fundamentals', () => {
  const row = (symbol: string, source_name: string | null) => ({ symbol, company_name: `${symbol} Inc`, market_cap: 100, snapshot_date: '2026-12-11', source_name });

  it('names on the view whose figures the rows are', () => {
    const tables = [{ spec: fundamentals!, rows: [row('AAA', 'Source B'), row('BBB', 'Source A'), row('CCC', 'Source B')], readAt: null, unavailable: false }];
    const { container } = render(<StoredDataView tables={tables} zone="UTC" />);
    expect(container.textContent).toContain(`${fundamentals!.source} · From Source A, Source B`);
  });

  it('makes up no source when the rows hold none', () => {
    const tables = [{ spec: fundamentals!, rows: [row('AAA', null)], readAt: null, unavailable: false }];
    const { container } = render(<StoredDataView tables={tables} zone="UTC" />);
    expect(container.textContent).not.toContain('· From');
  });
});
