// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MadeChange } from '@/lib/changes/made';
import { OPEN_LAUNCHER_EVENT, type LauncherRequest } from '@/lib/launcher-events';
import { noteLocalChange } from '@/lib/local-changes';
import { addLocalWatchItem, loadLocalWatchlist } from '@/lib/local-watchlist';
import { ChangesView } from '../ChangesView';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const accounts = () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
};

/** What an account's list leaves out. */
const LEFT_OUT = 'Price levels set on names you already watch are not listed yet.';

const words = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

const change = (over: Partial<MadeChange> = {}): MadeChange => ({
  id: 'c1', kind: 'add_watchlist', symbol: 'ADBE', at: new Date().toISOString(), shares: null, price: null, currency: null,
  state: 'done', why: null, target: 'w1', company: 'Adobe · Software', ...over,
});

describe('Changes Lyra made on Solo', () => {
  it('lists an add confirmed in Ask, under today, with the company', async () => {
    addLocalWatchItem({ symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    render(<ChangesView names={{ ADBE: 'Adobe · Software' }} />);

    const today = await screen.findByRole('region', { name: 'Today' });
    expect(within(today).getByText('Added ADBE to your watchlist')).toBeTruthy();
    // The company and the time. Its group is on the stock page.
    expect(words(today)).toMatch(/Adobe · \d{1,2}:\d{2}[ap]m/);
    expect(words(today)).not.toContain('Software');
    const month = screen.getByRole('region', { name: 'This month' });
    expect(within(month).getByText('1 change')).toBeTruthy();
    expect(within(month).getByText('All confirmed by you first')).toBeTruthy();
    expect(words(screen.getByText(/Every change was confirmed by you first\./))).toBe('Every change was confirmed by you first. How it works');
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('/account/how-it-works');
    // Ask sets no price level on this device, so nothing is left out of the list.
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });

  it('opens with the month as a line, a dot for each change on the day it was made', async () => {
    addLocalWatchItem({ symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_watchlist', symbol: 'MSFT' });
    const { container } = render(<ChangesView />);

    const today = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    expect(await screen.findByRole('img', { name: `2 changes this month, on ${today}` })).toBeTruthy();
    const dots = [...container.querySelectorAll<HTMLElement>('[data-date-dot]')];
    expect(dots.map((dot) => dot.getAttribute('data-date-dot'))).toEqual([today, today]);
    // In ink: a day belongs to no holding, so it takes no holding's colour. The second sits one dot up.
    expect(dots.every((dot) => /\bbg-ink(?!-)/.test(dot.className))).toBe(true);
    expect(dots.map((dot) => dot.getAttribute('data-level'))).toEqual(['0', '1']);
  });

  it('gives each row a tile for where the change landed', async () => {
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_portfolio', symbol: 'MSFT', quantity: 10, price: 400 });
    const { container } = render(<ChangesView names={{ MSFT: 'Microsoft · Software' }} />);

    await screen.findByText('Added MSFT to your portfolio');
    const tile = (id: string) => container.querySelector(`[data-change="${id}"] [aria-hidden]`)!.className;
    const ids = [...container.querySelectorAll('[data-change]')].map((row) => row.getAttribute('data-change')!);
    const classes = ids.map(tile);
    expect(classes.some((name) => name.includes('bg-positive-tint'))).toBe(true);
    expect(classes.some((name) => name.includes('bg-accent-tint'))).toBe(true);
    // A portfolio add shows the figures typed where the time would be.
    expect(words(container)).toMatch(/Microsoft · 10 at \S*400\.00/);
  });

  it('asks once, says what goes back, and then marks the change undone', async () => {
    addLocalWatchItem({ symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    render(<ChangesView />);

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Added ADBE to your watchlist' }));
    const sheet = screen.getByRole('dialog', { name: 'Undo this?' });
    // The row itself, as the list shows it, then what goes back.
    expect(words(sheet)).toMatch(/Added ADBE to your watchlist\d{1,2}:\d{2}[ap]m/);
    // One sentence to a line: each part is its own paragraph.
    expect(within(sheet).getByText('ADBE comes off your watchlist.').tagName).toBe('P');
    expect(within(sheet).getByText('Its price level and note go with it.').tagName).toBe('P');

    // Keep it first, then Undo, side by side.
    expect(within(sheet).getAllByRole('button').map((button) => button.textContent).filter((name) => name)).toEqual(['Keep it', 'Undo']);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Undo' }));
    // The row's own mark shows it. The words are said aloud only, since the mark is silent.
    expect((await screen.findByText('ADBE is off your watchlist.')).getAttribute('role')).toBe('status');
    expect(screen.getByText('Undone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo:/ })).toBeNull();
    expect(loadLocalWatchlist()).toEqual([]);
  });

  it('changes nothing when the reader keeps it', async () => {
    addLocalWatchItem({ symbol: 'ADBE' });
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    render(<ChangesView />);

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Added ADBE to your watchlist' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(loadLocalWatchlist().map((item) => item.symbol)).toEqual(['ADBE']);
  });

  it('says why a change can no longer be undone, with no Undo', async () => {
    noteLocalChange({ kind: 'add_watchlist', symbol: 'ADBE' });
    render(<ChangesView />);

    expect(await screen.findByText('ADBE is no longer on your watchlist.')).toBeTruthy();
    expect(screen.getByText('This one cannot be undone now')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('says Lyra has changed nothing, and opens Ask', async () => {
    const opened: string[] = [];
    const listen = (event: Event) => opened.push((event as CustomEvent<LauncherRequest>).detail.slot);
    window.addEventListener(OPEN_LAUNCHER_EVENT, listen);
    render(<ChangesView />);

    expect(await screen.findByText('Lyra has changed nothing')).toBeTruthy();
    expect(screen.getByText('It only acts when you confirm.')).toBeTruthy();
    expect(screen.getByText(/Changes you confirm in Ask are listed here\./)).toBeTruthy();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ask Lyra' }));
    expect(opened).toEqual(['chat']);
    window.removeEventListener(OPEN_LAUNCHER_EVENT, listen);
  });
});

describe('Changes Lyra made with an account', () => {
  it("reads the reader's own changes and undoes one through the endpoint Ask uses", async () => {
    accounts();
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    let current = [change(), change({ id: 't1', kind: 'log_trade', symbol: 'NVDA', shares: 20, price: 120.2, currency: 'USD', target: 't1', company: null })];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
      if (init?.method === 'DELETE') {
        current = current.map((row) => (row.id === 'c1' ? { ...row, state: 'undone' as const } : row));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ ok: true, changes: current }));
    });
    render(<ChangesView />);

    expect(await screen.findByText('Logged: bought 20 NVDA at US$120.20')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo: Added ADBE to your watchlist' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Undone')).toBeTruthy();
    expect(calls.find((call) => call.method === 'DELETE')).toEqual({ url: '/api/watchlist', method: 'DELETE', body: { id: 'w1', source: 'chat' } });
    expect(calls.filter((call) => call.url === '/api/account/changes')).toHaveLength(2);
  });

  it('says what went wrong when an undo is refused, and keeps the change', async () => {
    accounts();
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ ok: false, error: 'Undo NVDA trades in reverse order - newest first.' }), { status: 400 })
        : new Response(JSON.stringify({ ok: true, changes: [change({ id: 't1', kind: 'log_trade', symbol: 'NVDA', shares: 20, price: 120.2, target: 't1' })] })));
    render(<ChangesView />);

    fireEvent.click(await screen.findByRole('button', { name: /^Undo: Logged/ }));
    // The trade log's own words: they never promise cash Lyra may not hold.
    expect(words(screen.getByRole('dialog'))).toContain('If you changed NVDA since this trade, only its 20 shares come off.');
    expect(words(screen.getByRole('dialog'))).toContain('Any saved cash it moved goes back.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undo NVDA trades in reverse order - newest first.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Undo: Logged/ })).toBeTruthy();
  });

  /** An undo with no usable answer. What the list says when it is read after it is up to each test. */
  const lostUndo = (answer: () => Response, after: () => Response) => {
    accounts();
    let tried = false;
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        tried = true;
        return answer();
      }
      return tried ? after() : new Response(JSON.stringify({ ok: true, changes: [change()] }));
    });
  };
  const list = (over: Partial<MadeChange>) => new Response(JSON.stringify({ ok: true, changes: [change(over)] }));
  const pressUndo = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Added ADBE to your watchlist' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Undo' }));
  };
  const LOST: Array<[string, () => Response]> = [
    ['no answer came', () => { throw new TypeError('Failed to fetch'); }],
    ['the answer was a gateway page', () => new Response('<html>Gateway Timeout</html>', { status: 504 })],
    ['the server lost its own answer', () => new Response(JSON.stringify({ ok: false, unsure: true, error: 'Lyra could not confirm it.' }), { status: 400 })],
  ];

  it.each(LOST)('shows an undo that went through as undone, when %s', async (_why, answer) => {
    lostUndo(answer, () => list({ state: 'undone' }));
    render(<ChangesView />);
    await pressUndo();

    expect(await screen.findByText('Undone')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('ADBE is off your watchlist.');
    expect(words(document.body)).not.toMatch(/could not/);
  });

  it.each(LOST)('says it could not confirm an undo the list does not show, when %s', async (_why, answer) => {
    lostUndo(answer, () => list({}));
    render(<ChangesView />);
    await pressUndo();

    expect(await screen.findByText('Lyra could not confirm this was undone.')).toBeTruthy();
    expect(words(document.body)).toContain('The list was read again and it is not undone.');
    expect(words(document.body)).not.toContain('could not be undone');
    expect(screen.getByRole('button', { name: 'Undo: Added ADBE to your watchlist' })).toBeTruthy();
  });

  it('goes by the row when the name came off and could not be marked undone', async () => {
    lostUndo(LOST[0]![1], () => list({ state: 'gone', why: 'ADBE is no longer on your watchlist.' }));
    render(<ChangesView />);
    await pressUndo();

    expect(await screen.findByText('This one cannot be undone now')).toBeTruthy();
    // Once, by the row's own notice, for a reader who hears the page as well.
    expect(screen.getAllByRole('status').filter((said) => said.textContent?.includes('ADBE is no longer on your watchlist.'))).toHaveLength(1);
    expect(words(document.body)).not.toContain('could not confirm');
  });

  it('asks the reader to check a list that could not be read either, and goes by it once it is', async () => {
    let reads = 0;
    lostUndo(LOST[0]![1], () => (++reads === 1 ? new Response('{}', { status: 500 }) : list({ state: 'undone' })));
    render(<ChangesView />);
    await pressUndo();

    expect(await screen.findByText('Lyra could not confirm this was undone.')).toBeTruthy();
    expect(words(document.body)).toContain('Check the list before you try again.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Undone')).toBeTruthy();
    expect(screen.queryByText('Lyra could not confirm this was undone.')).toBeNull();
  });

  it('says only trades are listed while the account cannot list adds yet', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, changes: [], addsListed: false })));
    render(<ChangesView />);

    expect(await screen.findByText('Lyra has logged no trades for you')).toBeTruthy();
    expect(screen.getByText(/Trades you confirm in Ask are listed here\./)).toBeTruthy();
    expect(screen.queryByText('Lyra has changed nothing')).toBeNull();
  });

  // A price level set on a name already watched is recorded nowhere, so an account's list is never every change.
  it('says no changes are listed, never that Lyra changed nothing, once the account lists adds too', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, changes: [], addsListed: true })));
    render(<ChangesView />);

    expect(await screen.findByText('No changes listed yet')).toBeTruthy();
    expect(screen.queryByText('Lyra has changed nothing')).toBeNull();
    expect(screen.getByText(/Changes you confirm in Ask are listed here\./)).toBeTruthy();
    expect(screen.getByText(LEFT_OUT)).toBeTruthy();
  });

  it('says at the foot of the list which changes are not in it', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, changes: [change()], addsListed: true })));
    render(<ChangesView />);

    expect(await screen.findByText('Added ADBE to your watchlist')).toBeTruthy();
    const left = screen.getByText(LEFT_OUT);
    // Said once, right over the source line.
    expect(words(left.nextElementSibling!)).toBe('Every change was confirmed by you first. How it works');
  });

  it("keeps this device's own words where the server says it holds no accounts", async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, demo: true })));
    render(<ChangesView />);

    expect(await screen.findByText('Lyra has changed nothing')).toBeTruthy();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });

  it('asks a signed-out visitor to sign in', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 401 }));
    render(<ChangesView />);

    expect(await screen.findByText('Sign in to see the changes Lyra made.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
  });

  it('says the list could not be read, instead of an empty list', async () => {
    accounts();
    vi.stubGlobal('fetch', async () => new Response('{"ok":false}', { status: 500 }));
    render(<ChangesView />);

    expect(words(await screen.findByRole('alert'))).toContain('The list could not be read');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('Lyra has logged no trades for you')).toBeNull();
    expect(screen.queryByText('Lyra has changed nothing')).toBeNull();
  });
});
