// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07). A sort, a filter, a tab and how far "Show more" went stay with the page's own
 * entry in the browser's history: Back from a stock page returns to the list as it was left, and a link to the page
 * starts as the page opens. Here "Back" is the page mounted again on the same entry, which is what the browser and
 * Next do, and "a link" is a new entry.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import { TableHeading, sortedTableRows, useTableSort } from '@/components/tables/heading';
import { atLeast, onOrOff, oneOf, someNames, useKeptChoice } from '@/components/use-kept-choice';
import type { FeedItem } from '@/lib/feed';

beforeEach(() => void vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const entry = () => window.history.state as Record<string, unknown> | null;
/** A link to the page: a new entry, with only what Next puts there. */
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);

const SIZES = ['small', 'medium', 'large'] as const;
function Picker({ name = 'size' as string | null }) {
  const [size, setSize] = useKeptChoice<(typeof SIZES)[number]>(name, 'small', oneOf(SIZES));
  const [more, setMore] = useKeptChoice('more', 10, atLeast(10));
  const [wide, setWide] = useKeptChoice('wide', false, onOrOff);
  const [open, setOpen] = useKeptChoice<string[]>('open', [], someNames);
  return (
    <div>
      <p>size {size}, more {more}, wide {String(wide)}, open {open.join('+') || 'none'}</p>
      {SIZES.map((item) => <button key={item} type="button" onClick={() => setSize(item)}>{item}</button>)}
      <button type="button" onClick={() => { setMore((n) => n + 10); setMore((n) => n + 10); }}>Show more twice</button>
      <button type="button" onClick={() => setWide(true)}>Wide</button>
      <button type="button" onClick={() => setOpen((rows) => [...rows, `row${rows.length + 1}`])}>Open a row</button>
    </div>
  );
}
const drawn = () => screen.getByText(/^size /).textContent;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** Leaves the page and comes Back to the same entry. */
function leaveAndComeBack(page: React.ReactElement) {
  cleanup();
  return render(page);
}

describe('a choice kept with the page', () => {
  it('opens as the page opens, on the server and in the browser', () => {
    expect(renderToString(<Picker />).replace(/<!-- -->/g, '')).toContain('size small, more 10, wide false, open none');
    render(<Picker />);
    expect(drawn()).toBe('size small, more 10, wide false, open none');
    // Nothing is written until the reader chooses.
    expect(entry()?.lyraKept).toBeUndefined();
  });

  it('is there again on Back, each choice on its own, and drawn on the first paint', () => {
    window.history.replaceState({ __NA: true, tree: 'the page' }, '', window.location.href);
    render(<Picker />);
    press('large');
    press('Show more twice');
    press('Wide');
    press('Open a row');
    press('Open a row');
    expect(drawn()).toBe('size large, more 30, wide true, open row1+row2');
    // What Next keeps on the entry is still there beside it.
    expect(entry()).toEqual({ __NA: true, tree: 'the page', lyraKept: { size: 'large', more: 30, wide: true, open: ['row1', 'row2'] } });

    leaveAndComeBack(<Picker />);
    expect(drawn()).toBe('size large, more 30, wide true, open row1+row2');
  });

  it('starts as the page opens when a link is followed to it, and puts nothing in the address', () => {
    const address = window.location.href;
    render(<Picker />);
    press('medium');
    expect(window.location.href).toBe(address);
    cleanup();
    followALink();
    render(<Picker />);
    expect(drawn()).toBe('size small, more 10, wide false, open none');
  });

  it('ignores a kept value the page does not offer', () => {
    window.history.replaceState({ lyraKept: { size: 'huge', more: 3, wide: 'yes', open: ['a', 7] } }, '', window.location.href);
    render(<Picker />);
    expect(drawn()).toBe('size small, more 10, wide false, open none');
  });

  it('puts the choice back after Next has dropped it from the entry, on the next draw', () => {
    const { rerender } = render(<Picker />);
    press('medium');
    // A refresh of the page: Next writes its own values and nothing else.
    window.history.replaceState({ __NA: true }, '', window.location.href);
    expect(entry()?.lyraKept).toBeUndefined();
    rerender(<Picker />);
    expect(entry()?.lyraKept).toEqual({ size: 'medium' });
    // A choice never made is never written.
    expect(drawn()).toBe('size medium, more 10, wide false, open none');
  });

  it('keeps nothing when it is given no name', () => {
    render(<Picker name={null} />);
    press('large');
    expect(drawn()).toContain('size large');
    expect(entry()?.lyraKept).toBeUndefined();
    leaveAndComeBack(<Picker name={null} />);
    expect(drawn()).toContain('size small');
  });
});

describe('between tests', () => {
  it('a choice made in one test', () => {
    render(<Picker />);
    press('large');
    expect(entry()?.lyraKept).toEqual({ size: 'large' });
  });

  it('is not there in the next: each test starts as a new visit does (tests/setup/fresh-history.ts)', () => {
    expect(entry()?.lyraKept).toBeUndefined();
    render(<Picker />);
    expect(drawn()).toContain('size small');
  });
});

type Column = 'name' | 'price';
const ROWS = [{ name: 'Bravo', price: 3 }, { name: 'Alpha', price: 9 }, { name: 'Charlie', price: 1 }];
function Table({ keys = ['name', 'price'] as readonly Column[] }) {
  const { sort, toggle } = useTableSort<Column>(null, { as: 'table.sort', keys });
  const rows = sortedTableRows(ROWS, sort, (row, key) => row[key]);
  return (
    <table>
      <thead><tr>
        <TableHeading label="Name" help="The company" sortKey="name" sort={sort} onSort={toggle} />
        <TableHeading label="Price" help="Its last price" sortKey="price" sort={sort} onSort={toggle} />
      </tr></thead>
      <tbody>{rows.map((row) => <tr key={row.name}><td>{row.name}</td></tr>)}</tbody>
    </table>
  );
}
const order = () => screen.getAllByRole('cell').map((cell) => cell.textContent).join(' ');
const sortBy = (label: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Sort by ${label}`) }));

describe("a table's order", () => {
  it('is the order chosen again on Back, and the order it opens in after a link', () => {
    render(<Table />);
    expect(order()).toBe('Bravo Alpha Charlie');
    sortBy('Price');
    sortBy('Price');
    expect(order()).toBe('Alpha Bravo Charlie');
    expect(entry()?.lyraKept).toEqual({ 'table.sort': { key: 'price', direction: 'descending' } });

    leaveAndComeBack(<Table />);
    expect(order()).toBe('Alpha Bravo Charlie');

    cleanup();
    followALink();
    render(<Table />);
    expect(order()).toBe('Bravo Alpha Charlie');
  });

  it('is not sorted by a column the table no longer has', () => {
    window.history.replaceState({ lyraKept: { 'table.sort': { key: 'price', direction: 'descending' } } }, '', window.location.href);
    render(<Table keys={['name']} />);
    expect(order()).toBe('Bravo Alpha Charlie');
  });

  it('keeps nothing where the table does not ask for it, as before', () => {
    function Plain() {
      const { sort, toggle } = useTableSort<Column>();
      return <table><thead><tr><TableHeading label="Price" help="Its last price" sortKey="price" sort={sort} onSort={toggle} /></tr></thead></table>;
    }
    render(<Plain />);
    sortBy('Price');
    expect(entry()?.lyraKept).toBeUndefined();
  });
});

describe('Latest news', () => {
  const TODAY = { zone: 'Australia/Sydney', todayIso: '2026-12-13' };
  const headline = (id: string, time: string): FeedItem => ({ id, kind: 'news', tone: 'pos', ticker: 'RKLB', who: 'Rocket Lab', company: 'Rocket Lab', text: `Headline ${id}`, time, source: 'Reuters', url: `https://example.com/${id}` });
  const signal: FeedItem = { id: 'sig-NVDA', kind: 'signal', tone: 'pos', ticker: 'NVDA', text: 'the engine\'s own sentence', time: '2026-12-12T22:05:00Z', source: 'Signal engine', who: 'Nvidia · Semiconductors', company: 'Nvidia', read: { score: 88, was: 72, basis: 'scan', status: 'strong_setup', wasStatus: 'watchlist_setup', momentum: 'Improving but has not confirmed' } };
  // Five headlines on one day, so the day ends in "Show 2 more".
  const items = [signal, ...['a', 'b', 'c', 'd', 'e'].map((id, at) => headline(id, `2026-12-12T${18 + at}:10:00Z`))];
  const chosen = () => within(screen.getByRole('radiogroup', { name: 'Show' })).getByRole('radio', { checked: true }).textContent;
  const day = () => screen.getByRole('region', { name: 'Today' });
  // A headline's row is a link to its source; a signal's row is a button that opens it here.
  const headlines = () => within(day()).queryAllByRole('link').length;
  const signals = () => within(day()).queryAllByText('NVDA').length;

  it('shows the filter chosen, and the day opened whole, again on Back', () => {
    render(<LiveWire items={items} {...TODAY} />);
    expect(chosen()).toBe('All');
    fireEvent.click(screen.getByRole('radio', { name: 'News' }));
    expect(headlines()).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: /Show 2 more/ }));
    expect(headlines()).toBe(5);

    leaveAndComeBack(<LiveWire items={items} {...TODAY} />);
    expect(chosen()).toBe('News');
    expect(headlines()).toBe(5);
    expect(signals()).toBe(0);
  });

  it('opens on All, with each day short, when a link is followed to it', () => {
    render(<LiveWire items={items} {...TODAY} />);
    fireEvent.click(screen.getByRole('radio', { name: 'News' }));
    cleanup();
    followALink();
    render(<LiveWire items={items} {...TODAY} />);
    expect(chosen()).toBe('All');
    expect(signals()).toBe(1);
    expect(headlines()).toBeLessThan(5);
  });
});
