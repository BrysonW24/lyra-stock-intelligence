// @vitest-environment jsdom
/** Stored data as explore-data-v3.html draws it: one line of days, rows that are their own bar chart, and a row opened. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORED_TABLES, storedIndexNames, type StoredTableData } from '@/lib/stored-tables';

let configured = true;
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => configured }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/data',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { StoredDataView } from '@/components/data/StoredDataView';

const [events, risks, fundamentals, valuation] = STORED_TABLES;
const READ = '2026-12-12T00:00:00Z';
const move = (i: number, extra: Record<string, unknown> = {}) => ({
  session_date: i < 2 ? '2026-12-11' : '2026-12-10', subject: i === 0 ? 'theme:semiconductors:us' : `NAME${i}`, region: 'us', kind: i === 0 ? 'theme_move' : 'name_move',
  direction: 'up', move_pct: i === 0 ? 4.24 : -(10 + i), source_name: 'Yahoo Finance', source_url: 'https://finance.example/x', read_at: READ, ...extra,
});
const live = (n: number): StoredTableData[] => [
  { spec: events!, rows: Array.from({ length: n }, (_, i) => move(i)), readAt: READ, unavailable: false },
  { spec: risks!, rows: [], readAt: null, unavailable: false },
  { spec: fundamentals!, rows: [], readAt: null, unavailable: false },
  { spec: valuation!, rows: [], readAt: null, unavailable: false },
];
const withEvents = (rows: StoredTableData['rows']): StoredTableData[] => {
  const tables = live(0);
  tables[0] = { ...tables[0]!, rows };
  return tables;
};

/** Sixty finished days ending on Friday 11 Dec, as /api/holdings/closes sends them. */
function yearOf(last = '2026-12-11', count = 60) {
  const end = Date.parse(`${last}T00:00:00Z`);
  const dates = Array.from({ length: count }, (_, at) => new Date(end - (count - 1 - at) * 86_400_000).toISOString().slice(0, 10));
  return { dates, closes: dates.map((_, at) => 100 + at), lastDayFinished: true };
}
const laptop = (on: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const card = (name: string | RegExp) => screen.getByRole('region', { name });
const rows = (name: string | RegExp) => within(card(name)).getAllByRole('listitem');
const width = (row: HTMLElement) => (row.querySelector('[data-range-fill]') as HTMLElement | null)?.style.width;
const tone = (row: HTMLElement) => row.querySelector('[data-range-fill]')?.className ?? '';
const pick = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Stored tables' })).getByRole('button', { name }));
const fact = (name: string) => within(card('What is stored')).getByText(name).closest('li')!.textContent;

beforeEach(() => {
  configured = true;
  laptop(false);
  window.history.replaceState(null, '', '/data');
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(cleanup);

describe('how fresh each table is', () => {
  const FRESH = 'The newest row in each table';
  const four = (): StoredTableData[] => {
    const tables = live(2);
    tables[1] = { ...tables[1]!, rows: [{ symbol: 'NVDA', risk_date: '2026-12-12', event_risk: 'low', computed_at: '2026-12-12T00:00:00Z' }] };
    tables[2] = { ...tables[2]!, rows: [{ symbol: 'AAPL', market_cap: 10, snapshot_date: '2026-12-02' }] };
    tables[3] = { ...tables[3]!, rows: [{ symbol: 'NVDA', pe_ratio: 30, computed_at: '2026-12-08T01:00:00Z' }] };
    return tables;
  };

  it('puts a dot for each table on one line of two weeks to the day it was read, and names each day in order', () => {
    render(<StoredDataView tables={four()} readAt={READ} zone="UTC" />);
    const fresh = card(FRESH);
    expect(within(fresh).getByRole('img').getAttribute('aria-label')).toBe(`${FRESH}: Fundamentals 2 Dec, Valuations 8 Dec, Market events 11 Dec, Event risks 12 Dec`);
    expect(fresh.textContent).toContain('28 Nov');
    expect(fresh.textContent).toContain('Read 12 Dec, 12am UTC time');
    const said = fresh.textContent!;
    const at = ['Fundamentals2 Dec', 'Valuations8 Dec', 'Market events11 Dec', 'Event risks12 Dec'].map((words) => said.replace(/(\D) (\d)/g, '$1$2').indexOf(words));
    expect(at.every((place) => place >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('says in words when a table is empty or could not be read, and gives neither a dot', () => {
    const tables = live(2);
    tables[2] = { ...tables[2]!, unavailable: true };
    render(<StoredDataView tables={tables} readAt={READ} zone="UTC" />);
    const fresh = card(FRESH);
    expect(within(fresh).getByRole('img').getAttribute('aria-label')).toBe(`${FRESH}: Market events 11 Dec`);
    expect(fresh.textContent).toContain('Not read');
    expect(fresh.textContent).toContain('None yet');
  });

  it('stays the same card in the same place when another table is picked, empty or not read', () => {
    const tables = live(2);
    tables[2] = { ...tables[2]!, unavailable: true };
    render(<StoredDataView tables={tables} readAt={READ} zone="UTC" />);
    const before = card(FRESH);
    const text = before.textContent;
    pick('Valuations');
    expect(screen.getAllByText('Nothing stored here yet.')).toHaveLength(1);
    expect(card(FRESH)).toBe(before);
    pick('Fundamentals');
    expect(screen.getAllByText('This table cannot be read just now.')).toHaveLength(1);
    expect(card(FRESH)).toBe(before);
    expect(before.textContent).toBe(text);
  });

  it('puts a stored time on the reader\'s own day', () => {
    const tables = live(0);
    tables[3] = { ...tables[3]!, rows: [{ symbol: 'NVDA', pe_ratio: 30, valuation_flag: 'fair', computed_at: '2026-12-10T22:30:00Z' }] };
    const { unmount } = render(<StoredDataView tables={tables} zone="Australia/Sydney" />);
    pick('Valuations');
    expect(card('Valuations, Fri 11 Dec')).toBeTruthy();
    unmount();
    render(<StoredDataView tables={tables} zone="UTC" />);
    pick('Valuations');
    expect(card('Valuations, Thu 10 Dec')).toBeTruthy();
  });
});

describe('the rows are their own bar chart', () => {
  it('says the move in words and draws it against the largest in its card, green up and red down', () => {
    render(<StoredDataView tables={withEvents([move(0), move(1, { move_pct: 8 }), move(3, { session_date: '2026-12-11', move_pct: -16 }), move(4, { session_date: '2026-12-11', move_pct: 0 })])} zone="UTC" />);
    const day = card('Market events, Fri 11 Dec');
    expect(day.textContent).toContain('Bars show the move that day');
    const [theme, up, down, flat] = rows('Market events, Fri 11 Dec');
    expect(theme!.textContent).toContain('Theme · rose 4.2%');
    expect(width(theme!)).toBe('26.5%');
    expect(up!.textContent).toContain('Rose 8%');
    expect(width(up!)).toBe('50%');
    expect(tone(up!)).toContain('bg-positive');
    expect(down!.textContent).toContain('Fell 16%');
    expect(width(down!)).toBe('100%');
    expect(tone(down!)).toContain('bg-negative');
    expect(flat!.textContent).toContain('Unchanged');
    expect(width(flat!)).toBeUndefined();
  });

  it('keeps a fall from a high out of the day\'s moves, and says which high', () => {
    render(<StoredDataView tables={withEvents([move(1, { subject: 'TER', move_pct: -8.4 }), move(1, { subject: 'MSFT', kind: 'drawdown', move_pct: -15.84 })])} zone="UTC" />);
    expect(card('Market events, Fri 11 Dec').textContent).not.toContain('MSFT');
    const falls = card(/^Below \d+-session high, Fri 11 Dec$/);
    expect(falls.textContent).toContain('Bars show how far below the high');
    expect(falls.textContent).toMatch(/15\.8% below \d+-session high/);
    expect(falls.textContent).not.toContain('Fell');
    // Each card's longest bar is its own largest figure, so the longer fall does not shrink the day's move.
    expect(width(rows('Market events, Fri 11 Dec')[0]!)).toBe('100%');
  });

  it('shows the newest day first and the days before it on Show older, whose bars leave the first ones alone', () => {
    render(<StoredDataView tables={live(15)} zone="UTC" />);
    const first = rows('Market events, Fri 11 Dec').map(width);
    expect(screen.queryByText('NAME14')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(screen.getByText('NAME14')).toBeTruthy();
    expect(rows('Market events, Fri 11 Dec').map(width)).toEqual(first);
    const heads = screen.getAllByRole('heading').map((head) => head.textContent);
    expect(heads.indexOf('Market events, Fri 11 Dec')).toBeLessThan(heads.indexOf('Market events, Thu 10 Dec'));
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  });

  it('gives the size of a company and a P/E the first series colour, and an event risk no bar', () => {
    const tables = live(0);
    tables[1] = { ...tables[1]!, rows: [{ symbol: 'NVDA', risk_date: '2026-12-11', event_risk: 'elevated', computed_at: READ }] };
    tables[2] = { ...tables[2]!, rows: [{ symbol: 'AAPL', company_name: 'Apple', market_cap: 4777.16, snapshot_date: '2026-12-11' }] };
    tables[3] = { ...tables[3]!, rows: [{ symbol: 'NVDA', pe_ratio: 30.123456, valuation_flag: 'fair', computed_at: '2026-12-11T01:00:00Z' }] };
    render(<StoredDataView tables={tables} zone="UTC" />);
    pick('Fundamentals');
    expect(card('Fundamentals, Fri 11 Dec').textContent).toContain('US$4,777.16 bn market cap');
    expect(tone(rows('Fundamentals, Fri 11 Dec')[0]!)).toContain('bg-series-1');
    pick('Valuations');
    expect(rows('Valuations, Fri 11 Dec')[0]!.textContent).toContain('P/E 30.12 · fair');
    expect(tone(rows('Valuations, Fri 11 Dec')[0]!)).toContain('bg-series-1');
    pick('Event risks');
    expect(rows('Event risks, Fri 11 Dec')[0]!.textContent).toContain('Elevated event risk');
    expect(rows('Event risks, Fri 11 Dec')[0]!.querySelector('[data-range-bar]')).toBeNull();
  });

  it('leads each company with its price and move once they are read, asked for by ticker, and never asks for a theme', async () => {
    closesRead.mockResolvedValue({ NAME1: yearOf() });
    render(<StoredDataView tables={live(2)} zone="UTC" />);
    await settle();
    expect(closesRead).toHaveBeenCalledTimes(1);
    expect(closesRead.mock.calls[0]![0]).toBe('NAME1');
    const [theme, name] = rows('Market events, Fri 11 Dec');
    expect(name!.textContent).toContain('$159.00');
    expect(name!.textContent).toContain('+0.6%');
    expect(theme!.textContent).not.toContain('$');
    expect(screen.getByText(/Prices: Yahoo Finance/)).toBeTruthy();
  });

  it('says so once when the prices cannot be read, and keeps the rows', async () => {
    render(<StoredDataView tables={live(2)} zone="UTC" />);
    await settle();
    expect(screen.getByRole('status').textContent).toBe('Prices could not be read just now.');
    expect(rows('Market events, Fri 11 Dec')).toHaveLength(2);
    expect(screen.queryByText(/Prices: Yahoo Finance/)).toBeNull();
  });
});

describe('a row opened', () => {
  const AVGO = move(1, { subject: 'AVGO', move_pct: -5.412, direction: 'down' });
  const names = { AVGO: { company: 'Broadcom', industry: 'Semiconductors' } };

  it('takes the list\'s place on a phone: what happened, its day, every column and the source', async () => {
    closesRead.mockResolvedValue({ AVGO: yearOf() });
    render(<StoredDataView tables={withEvents([move(0), AVGO])} names={names} zone="UTC" />);
    await settle();
    fireEvent.click(within(rows('Market events, Fri 11 Dec')[1]!).getByRole('button'));
    await settle();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AVGO fell 5.4%');
    expect(screen.getByText('Broadcom · Fri 11 Dec')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Stored tables' })).toBeNull();
    expect(fact('Table')).toContain('Market events');
    expect(fact('Industry')).toContain('Semiconductors');
    expect(fact('Move %')).toContain('-5.41');
    expect(fact('Direction')).toContain('Down');
    expect(fact('Read')).toContain('12 Dec, 12am UTC time');
    const source = within(card('What is stored')).getByRole('link', { name: /Source.*Yahoo Finance.*opens in a new tab/ });
    expect(source.getAttribute('href')).toBe('https://finance.example/x');
    expect(source.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: 'Open AVGO' }).getAttribute('href')).toBe('/tickers/AVGO');
    // The day is marked on the line, in words beside its dot.
    expect(screen.getByText('Down 5.4%')).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get('row')).toBe('market_events~AVGO~name_move~2026-12-11');
  });

  it('comes back to the same row on Back, and is there again from its address', async () => {
    const { unmount } = render(<StoredDataView tables={withEvents([move(0), AVGO])} names={names} zone="UTC" />);
    await settle();
    fireEvent.click(within(rows('Market events, Fri 11 Dec')[1]!).getByRole('button'));
    const address = window.location.search;
    act(() => {
      window.history.replaceState(null, '', '/data');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(document.activeElement).toBe(within(rows('Market events, Fri 11 Dec')[1]!).getByRole('button'));
    unmount();
    window.history.replaceState(null, '', `/data${address}`);
    render(<StoredDataView tables={withEvents([move(0), AVGO])} names={names} zone="UTC" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AVGO fell 5.4%');
    // Nothing is behind an address, so its Back shows the list.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(card('Market events, Fri 11 Dec')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('opens its own table from its address, with older rows on show beside it, and shows the list for a row that is gone', () => {
    laptop(true);
    const tables = live(3);
    tables[3] = { ...tables[3]!, rows: [{ symbol: 'NVDA', pe_ratio: 30, computed_at: '2026-12-11T01:00:00Z' }, { symbol: 'AMD', pe_ratio: 20, computed_at: '2026-12-09T01:00:00Z' }] };
    window.history.replaceState(null, '', '/data?row=valuation_metrics~AMD~2026-12-09');
    const { unmount } = render(<StoredDataView tables={tables} zone="UTC" />);
    expect(screen.getByRole('button', { name: 'Valuations' }).getAttribute('aria-pressed')).toBe('true');
    expect(card('Valuations, Wed 9 Dec').querySelector('[data-picked]')?.textContent).toContain('AMD');
    unmount();
    window.history.replaceState(null, '', '/data?row=market_events~GONE~2020-01-01');
    render(<StoredDataView tables={tables} zone="UTC" />);
    expect(card('Market events, Fri 11 Dec')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'What is stored' })).toBeNull();
  });

  it('sits beside the list on a laptop, in place of the line of days, with its row picked', async () => {
    laptop(true);
    render(<StoredDataView tables={withEvents([move(0), AVGO])} names={names} zone="UTC" />);
    fireEvent.click(within(rows('Market events, Fri 11 Dec')[1]!).getByRole('button'));
    await settle();
    expect(rows('Market events, Fri 11 Dec')[1]!.hasAttribute('data-picked')).toBe(true);
    expect(card('What is stored')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'The newest row in each table' })).toBeNull();
    // Another row takes its place, and one Back still returns to the list.
    const length = window.history.length;
    fireEvent.click(within(rows('Market events, Fri 11 Dec')[0]!).getByRole('button'));
    expect(screen.getByText('Semiconductors rose 4.2%')).toBeTruthy();
    expect(window.history.length).toBe(length);
  });

  it('gives a theme no price, no logo and no company page', () => {
    render(<StoredDataView tables={live(1)} zone="UTC" />);
    fireEvent.click(screen.getByRole('button', { name: /Semiconductors/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Semiconductors rose 4.2%');
    expect(fact('Region')).toContain('United States');
    expect(screen.queryByRole('link', { name: /^Open / })).toBeNull();
    expect(document.body.textContent).not.toContain('theme:semiconductors:us');
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('rounds its figures, never to -0, and says when Lyra stored a row, with no clock where only a day is stored', () => {
    const tables = withEvents([move(1, { subject: 'NAMEA', move_pct: -0.001 })]);
    tables[2] = { ...tables[2]!, rows: [{ symbol: 'AAPL', company_name: 'Apple', market_cap: 4777.16, snapshot_date: '2026-12-11' }] };
    tables[3] = { ...tables[3]!, rows: [{ symbol: 'NVDA', pe_ratio: 30.123456, price_to_sales: 12.98765, rule_of_40: 61.5555, valuation_flag: 'fair', computed_at: '2026-12-11T01:00:00Z' }] };
    const open = (table: string, row: RegExp) => {
      window.history.replaceState(null, '', '/data');
      const view = render(<StoredDataView tables={tables} zone="UTC" />);
      if (table !== 'Market events') pick(table);
      fireEvent.click(screen.getByRole('button', { name: row }));
      return view;
    };
    const first = open('Market events', /NAMEA/);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('NAMEA unchanged');
    expect(fact('Move %')).toBe('Move %0');
    first.unmount();
    const second = open('Valuations', /NVDA/);
    expect(fact('P/E')).toContain('30.12');
    expect(fact('Price / sales')).toContain('12.99');
    expect(fact('Rule of 40')).toContain('61.56');
    expect(fact('Stored')).toContain('11 Dec, 1am UTC time');
    second.unmount();
    open('Fundamentals', /AAPL/);
    expect(fact('Stored')).toBe('Stored11 Dec');
  });

  it('withholds nonpositive P/S in an opened valuation row and retains small positives', () => {
    const shown = (price_to_sales: number | string | null) => {
      // Opening a row changes the address. Return to the list before each fresh mount.
      window.history.replaceState(null, '', '/data');
      const tables = live(0);
      tables[3] = { ...tables[3]!, rows: [{ symbol: 'SYN', pe_ratio: 20, price_to_sales, computed_at: READ }] };
      const view = render(<StoredDataView tables={tables} zone="UTC" />);
      pick('Valuations');
      fireEvent.click(screen.getByRole('button', { name: /SYN/ }));
      const value = fact('Price / sales');
      view.unmount();
      return value;
    };
    expect(shown(null)).toBe('Price / sales-');
    expect(shown(0)).toBe('Price / salesNot meaningful');
    expect(shown(-1)).toBe('Price / salesNot meaningful');
    expect(shown(0.004)).toBe('Price / sales0.0040');
    expect(shown(12.98765)).toBe('Price / sales12.99');
    expect(shown('0')).toBe('Price / salesNot meaningful');
    expect(shown('-0.37')).toBe('Price / salesNot meaningful');
    expect(shown('0.004')).toBe('Price / sales0.0040');
    expect(shown('12.98765')).toBe('Price / sales12.99');
    expect(shown('  ')).toBe('Price / sales-');
    expect(shown('0x10')).toBe('Price / sales-');
  });

  it('never links an address that is not a web address, and says when none is stored', () => {
    const { unmount } = render(<StoredDataView tables={withEvents([move(0, { source_url: 'javascript:alert(1)' })])} zone="UTC" />);
    fireEvent.click(screen.getByRole('button', { name: /Semiconductors/ }));
    expect(within(card('What is stored')).queryByRole('link')).toBeNull();
    unmount();
    window.history.replaceState(null, '', '/data');
    render(<StoredDataView tables={withEvents([move(0, { source_url: null })])} zone="UTC" />);
    fireEvent.click(screen.getByRole('button', { name: /Semiconductors/ }));
    expect(fact('Source')).toContain('Yahoo Finance, no link stored');
  });
});

describe('a market event about an index', () => {
  // As the market-events job stores it: the bare price-feed code as the subject, filed under its session.
  const taiex = { session_date: '2026-12-22', subject: '^TWII', region: 'asia', kind: 'index_move', direction: 'down', move_pct: -3.712,
    detected_at: '2026-12-22T08:10:00Z', source_name: 'Yahoo Finance', source_url: 'https://finance.example/twii', read_at: '2026-12-22T08:10:00Z' };

  it('names the index and its market, never its code, closed and opened', () => {
    const { container } = render(<StoredDataView tables={withEvents([taiex])} indexes={storedIndexNames()} zone="UTC" />);
    expect(screen.getByText('Taiex')).toBeTruthy();
    expect(screen.getByText('Index · Taiwan · fell 3.7%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Taiex/ }));
    expect(fact('What moved')).toContain('Taiex');
    // Opened, the region is the one the row gave: the index's market, not the session it is filed under.
    expect(fact('Region')).toContain('Taiwan');
    expect(fact('Move %')).toContain('-3.71');
    expect(container.textContent).not.toContain('^TWII');
    expect(container.textContent).not.toContain('ASIA');
  });

  it('draws no company logo for an index or a theme, and asks for no price of theirs', () => {
    // A scan list that happens to hold the code must not turn the index into a company.
    const { container } = render(<StoredDataView tables={withEvents([taiex, move(0, { session_date: '2026-12-22' })])} indexes={storedIndexNames()} names={{ '^TWII': { company: 'Not a company' } }} zone="UTC" />);
    expect(rows('Market events, Tue 22 Dec')).toHaveLength(2);
    expect(container.querySelectorAll('li img')).toHaveLength(0);
    expect(screen.queryByText(/Not a company/)).toBeNull();
    expect(closesRead).not.toHaveBeenCalled();
  });
});

describe('an ex-dividend notice whose ticker could not be checked', () => {
  const notice = (extra: Record<string, unknown>) => withEvents([move(2, { subject: 'ex-dividend:KO', kind: 'scheduled', direction: null, move_pct: null, ...extra })]);

  it('says so on its row and again when opened', () => {
    render(<StoredDataView tables={notice({ company_check: 'unread' })} zone="UTC" />);
    expect(screen.getByText('Ex-dividend · Company not checked · Thu 10 Dec')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /KO/ }));
    expect(screen.getByText('Lyra could not check that this ticker is still the same company.')).toBeTruthy();
  });

  it('says nothing of it when it was checked', () => {
    render(<StoredDataView tables={notice({})} zone="UTC" />);
    expect(screen.queryByText(/not checked/)).toBeNull();
  });
});

describe('the frames with nothing to show', () => {
  const down = () => live(0).map((table) => ({ ...table, unavailable: true }));

  it('says Solo stores no data, under the four tables, and ends on its line', () => {
    configured = false;
    render(<StoredDataView tables={down()} />);
    expect(screen.getByText(/Solo stores no data/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Stored tables' })).toBeTruthy();
    expect(screen.getByText(/These tables fill only on the full site ·/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How it works' })).toBeTruthy();
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('says the page did not load and offers another try, with no tables to pick from', () => {
    render(<StoredDataView tables={down()} />);
    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(screen.getByText('This page did not load.')).toBeTruthy();
    expect(screen.getByText('Nothing is shown rather than something out of date.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Stored tables' })).toBeNull();
  });

  it('has the way back on its head in every state', () => {
    const back = () => screen.getByRole('link', { name: 'Back' }).getAttribute('href');
    const { unmount } = render(<StoredDataView tables={down()} />);
    expect(back()).toBe('/');
    unmount();
    render(<StoredDataView tables={live(2)} />);
    expect(back()).toBe('/');
  });

  it('keeps what follows the page in every state', () => {
    const after = <p>The scan check</p>;
    const { unmount } = render(<StoredDataView tables={down()} after={after} />);
    expect(screen.getByText('The scan check')).toBeTruthy();
    unmount();
    render(<StoredDataView tables={live(2)} after={after} />);
    expect(screen.getByText('The scan check')).toBeTruthy();
  });
});
