// @vitest-environment jsdom
/** Stored data shows no figure it does not hold, and names whose figures it shows. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => true }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/data',
  useSearchParams: () => new URLSearchParams(),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { StoredDataView } from '@/components/data/StoredDataView';
import { STORED_TABLES, type StoredRow, type StoredTableData } from '@/lib/stored-tables';

beforeEach(() => {
  window.history.replaceState(null, '', '/data');
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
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

describe('dates the events job keeps', () => {
  const date = (subject: string, session_date: string, extra: Record<string, unknown> = {}) => event({ subject, session_date, kind: 'scheduled', region: 'us', direction: null, move_pct: null, ...extra });
  const show = (rows: StoredRow[], readAt = '2026-12-11T12:00:00Z') =>
    render(<StoredDataView tables={[{ spec: events!, rows, readAt: null, unavailable: false }, empty(risks!), empty(fundamentals!), empty(valuation!)]} readAt={readAt} zone="Australia/Sydney" />);
  const heads = (container: HTMLElement) => [...container.querySelectorAll('h2')].map((head) => head.textContent).filter((words) => words?.startsWith('Market events'));
  const words = (name: string) => [...screen.getByRole('region', { name }).querySelectorAll('li')].map((row) => row.textContent);

  it('puts a date that has passed with its own day, and only what is still to come under coming dates', () => {
    const { container } = show([event({ session_date: '2026-12-10' }), date('earnings:AVGO', '2026-12-10'), date('earnings:ORCL', '2026-12-08'), date('earnings:COST', '2026-12-14')]);
    expect(heads(container)).toEqual(['Market events, Thu 10 Dec', 'Market events, coming dates']);
    expect(words('Market events, coming dates')).toEqual(['COSTEarnings · Mon 14 Dec']);
    // What moved leads its day, and the date that fell on it follows.
    expect(words('Market events, Thu 10 Dec').map((row) => row!.slice(0, 5))).toEqual(['NAMEA', 'AVGOE']);
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(heads(container)).toEqual(['Market events, Thu 10 Dec', 'Market events, Tue 8 Dec', 'Market events, coming dates']);
    fireEvent.click(within(screen.getByRole('region', { name: 'Market events, Tue 8 Dec' })).getByRole('button'));
    expect(screen.getByRole('region', { name: 'What is stored' }).textContent).toContain('Date passed');
    expect(document.body.textContent).not.toContain('Coming date');
  });

  it('keeps a New York date as coming until that day is over in New York', () => {
    // 10am on Friday in Sydney is still Thursday evening in New York.
    show([event({ session_date: '2026-12-09' }), date('earnings:AVGO', '2026-12-10')], '2026-12-10T23:00:00Z');
    expect(words('Market events, coming dates')).toEqual(['AVGOEarnings · Thu 10 Dec']);
    cleanup();
    show([event({ session_date: '2026-12-09' }), date('earnings:AVGO', '2026-12-10')], '2026-12-11T06:00:00Z');
    expect(screen.queryByRole('region', { name: 'Market events, coming dates' })).toBeNull();
  });

  it('never lets a day with only a passed date hide the newest day something moved, or stand for it', () => {
    const { container } = show([event({ session_date: '2026-12-08' }), date('earnings:AVGO', '2026-12-10')]);
    expect(heads(container)).toEqual(['Market events, Thu 10 Dec', 'Market events, Tue 8 Dec']);
    const fresh = screen.getByRole('region', { name: 'The newest row in each table' });
    expect(fresh.textContent).toContain('8 Dec');
    expect(fresh.textContent).not.toContain('10 Dec');
  });

  it('takes a rate decision for a date and never for a company', () => {
    const { container } = show([date('rba-decision', '2027-02-02', { region: 'asia' }), date('fomc-decision', '2027-01-27'), date('someone-new', '2027-01-29')]);
    expect(words('Market events, coming dates')).toEqual(['US Federal Reserve rate decisionInterest rates · Wed 27 Jan', 'someone-newComing date · Fri 29 Jan', 'RBA interest rate decisionInterest rates · Tue 2 Feb']);
    expect(container.querySelectorAll('li img')).toHaveLength(0);
    expect(closesRead).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /RBA interest rate decision/ }));
    expect(screen.queryByRole('link', { name: /^Open / })).toBeNull();
    expect(document.body.textContent).not.toContain('rba-decision');
  });

  it('gives an earnings date its company: the ticker alone, its price and its page', () => {
    show([date('earnings:AVGO', '2026-12-14')]);
    expect(closesRead.mock.calls[0]![0]).toBe('AVGO');
    fireEvent.click(screen.getByRole('button', { name: /AVGO/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AVGO earnings');
    expect(screen.getByRole('link', { name: 'Open AVGO' }).getAttribute('href')).toBe('/tickers/AVGO');
    expect(document.body.textContent).not.toContain('earnings:');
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
