// @vitest-environment jsdom
/** The three Ask pieces from the renders: the confirm card's name row, and the Do and Go next steps. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatWidget } from '@/components/chat/ChatWidget';

const hoisted = vi.hoisted(() => ({ accounts: true, path: '/' }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => hoisted.accounts,
}));
vi.mock('next/navigation', () => ({ usePathname: () => hoisted.path }));
// The reader's clock is Sydney's in every case here, so no case depends on the machine's zone.
vi.mock('@/lib/timezone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/timezone')>()),
  deviceTimezone: () => 'Australia/Sydney',
}));
// A plain link that goes nowhere: these cases are about Ask, not about the router.
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className} onClick={(event: MouseEvent) => event.preventDefault()}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  hoisted.accounts = true;
  hoisted.path = '/';
  closes = {};
  holdSave = null;
});

/** Every call the widget made to the watchlist store, by method. */
const saves: string[] = [];
/** The daily closes the card is given, by ticker. None unless a case sets them. */
let closes: Record<string, { dates: string[]; closes: number[] }> = {};
/** A save waits on this when a case sets it, so the card can be seen while it saves. */
let holdSave: Promise<void> | null = null;

/** Answers each question with the next reply in the list; a save to the watchlist answers with `saveReply`. */
function boot(
  replies: Array<Record<string, unknown>>,
  { authenticated = true, saveReply = { ok: true, data: { id: 'w1' } } as Record<string, unknown>, store = {} as Record<string, string> } = {},
) {
  const asked: string[][] = [];
  saves.length = 0;
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (key: string) => store[key] ?? null, setItem: () => {}, removeItem: () => {} } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated });
    if (url === '/api/watchlist') {
      saves.push(init?.method ?? 'GET');
      if (holdSave) await holdSave;
      return Response.json(init?.method === 'DELETE' ? { ok: true } : saveReply);
    }
    // The card's own read of the last 30 days: public closes, by ticker alone.
    if (url === '/api/holdings/closes') return Response.json({ closes });
    const body = JSON.parse(String(init?.body ?? '{}')) as { messages: { content: string }[] };
    asked.push(body.messages.map((m) => m.content));
    return Response.json(replies.shift() ?? { ok: true, text: 'Noted.' });
  }));
  return asked;
}

async function ask(question: string, onClose = () => {}) {
  const view = render(<ChatWidget open onClose={onClose} />);
  const box = await screen.findByPlaceholderText('Ask a question');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
  return view;
}

const ANSWER = {
  ok: true,
  text: 'ADBE scores 72 on the scan.',
  rows: [{ symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: { price: 'US$431.10', move: { text: '+0.6% today', tone: 'up' } } }],
  suggestions: ['How is that scored?', 'What moved it?', 'What else scores well?'],
  doStep: { type: 'add_watchlist', symbol: 'ADBE', label: 'Add ADBE to my watchlist' },
  goStep: { label: 'Open ADBE', href: '/tickers/ADBE' },
};

/** The chips under the newest answer, in order. */
const chips = () => [...document.querySelectorAll('ul[aria-label="Next steps"] li')].map((li) => li.textContent?.trim());

describe('the confirm card names what it would change', () => {
  const PRICE = { price: 'US$431.10', move: { text: '+0.6% today', tone: 'up' } };

  it("leads with the price and the day's move beside the ticker, not the score", async () => {
    boot([{ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, scoredDay: '2026-12-23', price: PRICE } }]);
    await ask('add ADBE to my watchlist');
    const row = (await screen.findByText('Adobe · Software')).closest('[data-card-name]') as HTMLElement;
    expect(within(row).getByText('ADBE')).toBeTruthy();
    expect(within(row).getByText('US$431.10')).toBeTruthy();
    expect(within(row).getByText('+0.6% today').className).toContain('text-positive');
    expect(within(row).queryByText('72')).toBeNull();
    expect(row.textContent).not.toContain('Score');
  });

  it('says whose price it is and its day under the row', async () => {
    boot([{ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: { ...PRICE, from: 'Yahoo Finance, Wed 23 Dec' } } }]);
    await ask('add ADBE to my watchlist');
    await screen.findByText('Adobe · Software');
    expect(document.querySelector('[data-card-from]')?.textContent).toBe('Price: Yahoo Finance, Wed 23 Dec');
  });

  it('draws the last 30 days beside the price once they are read', async () => {
    const days = Array.from({ length: 12 }, (_, place) => `2026-12-${String(place + 10).padStart(2, '0')}`);
    closes = { NWR: { dates: days, closes: days.map((_, place) => 40 + place) } };
    boot([{ ok: true, text: 'I can add NWR to your watchlist.', action: { type: 'add_watchlist', symbol: 'NWR', company: 'Northwind', score: 61, price: PRICE } }]);
    await ask('add NWR to my watchlist');
    const row = (await screen.findByText('Northwind')).closest('[data-card-name]') as HTMLElement;
    // It rose over the days read, so the small line is green.
    await vi.waitFor(() => expect(row.querySelector('svg [data-line="up"]')).toBeTruthy());
    expect(row.querySelector('[data-outline]')).toBeNull();
    // With no source sent for the price, the line's own is still said.
    expect(document.querySelector('[data-card-from]')?.textContent).toBe('Daily closes: Yahoo Finance');
  });

  it('draws no small line when the closes cannot be read, and keeps the price', async () => {
    boot([{ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: PRICE } }]);
    await ask('add ADBE to my watchlist');
    const row = (await screen.findByText('Adobe · Software')).closest('[data-card-name]') as HTMLElement;
    await vi.waitFor(() => expect(row.querySelector('[data-outline]')).toBeNull());
    expect(row.querySelector('svg [data-line]')).toBeNull();
    expect(within(row).getByText('US$431.10')).toBeTruthy();
  });

  it('shows a name the scan does not hold by its name alone, never a 0 or a dash', async () => {
    boot([{ ok: true, text: 'I can add ZZZZ to your watchlist.', action: { type: 'add_watchlist', symbol: 'ZZZZ', score: null } }]);
    await ask('add ZZZZ to my watchlist');
    const row = (await screen.findByText('ZZZZ')).closest('[data-card-name]') as HTMLElement;
    expect(within(row).queryByText('0')).toBeNull();
    expect(within(row).queryByText('-')).toBeNull();
    expect(within(row).queryByText('no score yet')).toBeNull();
    // No price and no line, so no source is claimed.
    await vi.waitFor(() => expect(row.querySelector('[data-outline]')).toBeNull());
    expect(document.querySelector('[data-card-from]')).toBeNull();
  });

  it('is grey shapes and the word Saving while it saves, then the done line', async () => {
    let finish = () => {};
    holdSave = new Promise<void>((done) => { finish = done; });
    boot([{ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: PRICE } }]);
    await ask('add ADBE to my watchlist');
    fireEvent.click(await screen.findByRole('button', { name: /Confirm/ }));
    const saving = (await screen.findByText('Saving')).closest('[data-card-saving]') as HTMLElement;
    expect(saving.getAttribute('aria-busy')).toBe('true');
    // Three shapes in one row, with the word under the card and not in it.
    expect(saving.querySelector('[data-saving-row]')!.children).toHaveLength(3);
    expect(saving.querySelector('[data-saving-row]')!.textContent).toBe('');
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    finish();
    expect(await screen.findByText('ADBE is on your watchlist.')).toBeTruthy();
    expect(screen.queryByText('Saving')).toBeNull();
    expect(saves).toEqual(['POST']);

    // Taking it back waits in the same shape, and says what it is doing.
    holdSave = new Promise<void>((done) => { finish = done; });
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect((await screen.findByText('Undoing')).closest('[data-card-saving]')).toBeTruthy();
    expect(screen.queryByText('Saving')).toBeNull();
    finish();
    await vi.waitFor(() => expect(screen.queryByText('Undoing')).toBeNull());
    expect(saves).toEqual(['POST', 'DELETE']);
  });

  it('says to sign in, in a notice with one quiet button, when nothing could be saved', async () => {
    boot([{ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: PRICE } }], { saveReply: { ok: false } });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated: true });
      if (url === '/api/watchlist') return Response.json({ ok: false }, { status: 401 });
      if (url === '/api/holdings/closes') return Response.json({ closes: {} });
      return Response.json({ ok: true, text: 'I can add ADBE to your watchlist.', action: { type: 'add_watchlist', symbol: 'ADBE', company: 'Adobe · Software', score: 72, price: PRICE } });
    }));
    await ask('add ADBE to my watchlist');
    fireEvent.click(await screen.findByRole('button', { name: /Confirm/ }));
    expect(await screen.findByText('Sign in to save ADBE to your watchlist.')).toBeTruthy();
    expect(screen.getByText('Nothing was saved.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(document.body.textContent).not.toMatch(/demo mode|real watchlist/i);
  });
});

describe('the next steps under an answer', () => {
  it('shows three at most, in the render order: Ask, Do, Go', async () => {
    boot([ANSWER]);
    await ask('Tell me about ADBE');
    await screen.findByText('ADBE scores 72 on the scan.');
    expect(chips()).toEqual(['How is that scored?', 'Add ADBE to my watchlist', 'Open ADBE']);
  });

  it('Go is a link to the name\'s page', async () => {
    boot([ANSWER]);
    await ask('Tell me about ADBE');
    expect((await screen.findByRole('link', { name: 'Open ADBE' })).getAttribute('href')).toBe('/tickers/ADBE');
  });

  it('Do opens the confirm card and changes nothing until Confirm', async () => {
    boot([ANSWER]);
    await ask('Tell me about ADBE');
    fireEvent.click(await screen.findByRole('button', { name: 'Add ADBE to my watchlist' }));
    // The reader's own words, then the card in the app's words, with the name row from the answer.
    expect(await screen.findByText('I can add ADBE to your watchlist. Confirm below and it is done - you can undo it.')).toBeTruthy();
    const row = screen.getAllByText('Adobe · Software').map((el) => el.closest('[data-card-name]')).find(Boolean) as HTMLElement;
    expect(within(row).getByText('US$431.10')).toBeTruthy();
    expect(within(row).queryByText('72')).toBeNull();
    expect(saves).toEqual([]);
    // No second Do while the card is open.
    expect(screen.queryByRole('button', { name: 'Add ADBE to my watchlist' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Confirm/ }));
    await screen.findByRole('button', { name: /Undo/ });
    expect(saves).toEqual(['POST']);
  });

  it('Not now closes the card and saves nothing', async () => {
    boot([ANSWER]);
    await ask('Tell me about ADBE');
    fireEvent.click(await screen.findByRole('button', { name: 'Add ADBE to my watchlist' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
    expect(saves).toEqual([]);
  });

  it('with no Do or Go from the reply, keeps the three Ask chips', async () => {
    boot([{ ...ANSWER, doStep: undefined, goStep: undefined }]);
    await ask('Tell me about ADBE');
    await screen.findByText('ADBE scores 72 on the scan.');
    expect(chips()).toEqual(['How is that scored?', 'What moved it?', 'What else scores well?']);
  });

  it('a page the reply points to wins the Go slot over the name\'s page', async () => {
    boot([{ ...ANSWER, link: { href: '/onboarding?beat=capital&only=1', label: 'Set your currency' } }]);
    await ask('Tell me about ADBE');
    await screen.findByText('ADBE scores 72 on the scan.');
    expect(screen.getByRole('link', { name: 'Set your currency' }).getAttribute('href')).toBe('/onboarding?beat=capital&only=1');
    expect(screen.queryByRole('link', { name: 'Open ADBE' })).toBeNull();
    expect(chips()).toHaveLength(3);
  });

  it('ignores a Do step that is anything but a watchlist add', async () => {
    boot([{ ...ANSWER, doStep: { type: 'log_trade', symbol: 'ADBE', label: 'Log a buy in ADBE' } }]);
    await ask('Tell me about ADBE');
    await screen.findByText('ADBE scores 72 on the scan.');
    expect(screen.queryByRole('button', { name: 'Log a buy in ADBE' })).toBeNull();
  });
});
