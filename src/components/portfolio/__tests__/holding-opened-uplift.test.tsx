// @vitest-environment jsdom
/**
 * portfolio-holding.html: an opened holding carries its money moves, its own trades, Open SYM and (on
 * Solo) Log a trade with the ticker filled in. Undo stays on the trade log.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { tradeWords } from '@/components/trades/useTradeLogs';
import { addLocalHolding } from '@/lib/local-portfolio';
import type { DashboardData } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/components/portfolio/AddHoldingForm', () => ({ AddHoldingForm: () => null }));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});
vi.mock('@/lib/use-split-history', () => {
  const read = () => ({ splits: [] });
  return { useSplitHistory: () => read };
});

const holding = {
  symbol: 'NVDA', quantity: 10, averagePrice: 100, currentPrice: 120, marketValue: 1200, unrealisedPnl: 200,
  unrealisedPnlPercent: 20, portfolioWeight: 100, signalScore: 50, scoreDelta: 0, signalStatus: 'no_signal',
  actionState: 'hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
};
const signal = { symbol: 'NVDA', companyName: 'NVIDIA', priceChange1d: 2, sample: false };
const account = { generatedFrom: 'supabase', mode: 'supabase', portfolio: [holding], signals: [signal], latestRun: { timeframe: '1h' } } as unknown as DashboardData;
const solo = { portfolio: [], signals: [], mode: 'solo', generatedFrom: 'demo', latestRun: { timeframe: '1h' } } as unknown as DashboardData;

const trade = (id: string, symbol: string, extra: Record<string, unknown> = {}) => ({
  id, symbol, side: 'buy', quantity_delta: 10, fill_price: 100, status: 'applied', created_at: '2026-12-10T01:00:00Z',
  traded_on: '2026-12-09', currency: 'USD', ...extra,
});

let tradesReply: () => Response;
beforeEach(() => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  vi.stubGlobal('localStorage', storage);
  tradesReply = () => new Response(JSON.stringify({ ok: true, logs: [trade('t1', 'NVDA'), trade('t2', 'AMD'), trade('t3', 'NVDA', { status: 'undone', quantity_delta: 2 })] }));
  vi.stubGlobal('fetch', async (url: string) =>
    String(url) === '/api/trades' ? tradesReply() : new Response(JSON.stringify({ ok: true, account: false, owner: null, plans: [], actions: {} })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Taps the row open, as the reader does, and returns its opened area. */
const opened = (container: HTMLElement, symbol: string) => {
  const row = within(container).getAllByRole('button', { name: `${symbol} details` })[0]!;
  const area = document.getElementById(row.getAttribute('aria-controls')!)!;
  if (area.hidden) fireEvent.click(row);
  return area;
};

describe('an opened holding on an account', () => {
  /** The figures card's rows, label and value, in order. */
  const lines = (area: HTMLElement) => within(within(area).getByRole('list', { name: 'What you hold' })).getAllByRole('listitem')
    .map((row) => `${row.querySelector('span')!.firstChild!.textContent}: ${row.querySelector('b')!.textContent}`);
  const worth = (area: HTMLElement) => area.querySelector('[data-holding-worth]')!.textContent!;
  const one = (data: DashboardData) => opened(render(<PortfolioView data={data} />).container, 'NVDA');
  const withHolding = (extra: Record<string, unknown>, more: unknown[] = []) =>
    ({ ...account, portfolio: [{ ...holding, ...extra }, ...more] }) as unknown as DashboardData;

  it('leads with the worth and the gain over its line, then the four figures, as the phone page does', () => {
    const area = one(account);
    expect(worth(area)).toMatch(/^WorthUS\$1,200/);
    expect(worth(area)).toContain('+US$200 (+20.0%) since you bought');
    // The scan gives this move no day, so it is not printed as today's.
    expect(worth(area)).toContain('Day not known');
    expect(area.querySelector('[data-holding-worth] [data-holding-line="NVDA"]')).toBeTruthy();
    expect(lines(area)).toEqual(['You hold: 10 shares', 'Average price: US$100.00', 'Paid: US$1,000', 'Share of your book: 100%']);
  });

  it('is two columns on a laptop: the worth, line and state, then the figures, plan, dividends, trades, Open and More', async () => {
    const area = one(withHolding({ riskState: 'elevated_risk', explanation: { ...holding.explanation, riskNotes: ['Setup score fell from 71 to 55.'] } }));
    const columns = area.querySelector('[data-holding-columns]') as HTMLElement;
    expect(columns.className.split(/\s+/)).toEqual(expect.arrayContaining(['gap-[16px]', 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]']));
    const [left, right] = [...columns.children] as HTMLElement[];
    expect(columns.children).toHaveLength(2);
    expect(left!.querySelector('[data-holding-worth]')).toBeTruthy();
    expect(within(left!).getByTestId('state-notice').textContent).toContain('Setup score fell from 71 to 55.');
    await waitFor(() => expect(right!.textContent).toContain('No plan written yet'));
    const words = right!.textContent!;
    const places = ['You hold', 'Your plan', 'Dividends', 'Trades', 'Open NVDA', 'More'].map((part) => words.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('asks for one holding\'s own dividends only once its row is opened', async () => {
    const asked: string[] = [];
    const answer = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      // The page reads the whole book's at once. This is the row asking for its own name alone.
      if (String(url) === '/api/holdings/actions') asked.push((JSON.parse(String(init?.body)) as { symbols: string[] }).symbols.join());
      return answer(url, init);
    });
    const { container } = render(<PortfolioView data={withHolding({ symbol: 'OPNA' }, [{ ...holding, symbol: 'OPNB' }])} />);
    await waitFor(() => expect(asked).toContain('OPNA,OPNB'));
    expect(asked).not.toContain('OPNA');
    opened(container, 'OPNA');
    await waitFor(() => expect(asked).toContain('OPNA'));
    expect(asked).not.toContain('OPNB');
  });

  it('says in words when a figure cannot be worked out, never $0', () => {
    const area = one(withHolding({ currentPrice: Number.NaN, marketValue: Number.NaN, unrealisedPnl: Number.NaN, averagePrice: 0 }));
    // A bare dash says nothing, so the figure itself is words too.
    expect(worth(area)).toMatch(/^WorthNot known/);
    expect(worth(area)).toContain('Not priced yet');
    expect(worth(area)).toContain('No cost saved');
    expect(lines(area).slice(0, 3)).toEqual(['You hold: 10 shares', 'Average price: No cost saved', 'Paid: No cost saved']);
    expect(area.textContent).not.toContain('$0');
  });

  it("uses the holding's own currency, and a plain number when the currency is unknown", () => {
    expect(lines(one(withHolding({ currency: 'GBP' })))).toContain('Paid: £1,000');
    cleanup();
    const unknown = lines(one(withHolding({ currency: 'unknown' })));
    expect(unknown).toContain('Paid: 1,000');
    expect(unknown).toContain('Average price: 100');
    expect(unknown.join(' ')).not.toContain('$');
  });

  it('prices a trade in pence as currency unknown, never as pounds', () => {
    expect(tradeWords({ ...trade('t9', 'VOD.L'), currency: 'GBp' } as Parameters<typeof tradeWords>[0])).toBe('Bought 10 at 100.00 (currency unknown)');
    expect(tradeWords({ ...trade('t9', 'VOD.L'), currency: 'GBP' } as Parameters<typeof tradeWords>[0])).toBe('Bought 10 at £100.00');
  });

  it('says the average is this lot only when an account holds the name in more than one lot', () => {
    const { container } = render(<PortfolioView data={withHolding({ id: 'lot-1' }, [{ ...holding, id: 'lot-2', quantity: 4, averagePrice: 90 }])} />);
    const area = opened(container, 'NVDA');
    expect(area.querySelector('[data-lot-words]')?.textContent).toBe('This lot only, one of 2 lots of NVDA.');
  });

  it("lists only this holding's trades, newest first, with undone ones marked, and links to the trade log", async () => {
    const { container } = render(<PortfolioView data={account} />);
    opened(container, 'NVDA');
    const trades = container.querySelector('[data-holding-trades="NVDA"]') as HTMLElement;
    await waitFor(() => expect(trades.textContent).toContain('1 logged, 1 undone'));
    expect(trades.textContent).toContain('Bought 10 at US$100.00');
    expect(trades.textContent).toContain('Bought 2 at US$100.00, undone');
    expect(trades.textContent).not.toContain('AMD');
    expect(within(trades).getByRole('link', { name: 'Trade log' }).getAttribute('href')).toBe('/trades');
  });

  it('says the trade log is unavailable when it cannot be read, never "None logged"', async () => {
    tradesReply = () => new Response(JSON.stringify({ ok: false, error: 'boom' }), { status: 500 });
    const { container } = render(<PortfolioView data={account} />);
    const trades = container.querySelector('[data-holding-trades="NVDA"]') as HTMLElement;
    await waitFor(() => expect(trades.textContent).toContain('Trade log unavailable'));
    expect(trades.textContent).not.toContain('None logged');
  });

  it('opens the name page from a quiet button, capped in width, and offers no device-only Log a trade', () => {
    const { container } = render(<PortfolioView data={account} />);
    const area = opened(container, 'NVDA');
    const open = within(area).getByRole('link', { name: 'Open NVDA' });
    expect(open.getAttribute('href')).toBe('/tickers/NVDA');
    // The walk of 17 Dec: Open NVDA and Add holding were both gradient primaries, and Open stretched across the card at 1280.
    expect(open.className).not.toContain('--lyra-brand-gradient');
    expect(open.className.split(/\s+/)).toEqual(expect.arrayContaining(['border-line-strong', 'min-h-11', 'md:max-w-[320px]']));
    expect(within(area).queryByRole('button', { name: 'Log a trade in NVDA' })).toBeNull();
  });
});

describe('the rest of an opened holding\'s actions on a wide screen', () => {
  it('sit one tap down in a closed More row, beside no other button', () => {
    const { container } = render(<PortfolioView data={account} />);
    const area = opened(container, 'NVDA');
    const more = area.querySelector('[data-row-more] details')!;
    expect(more.hasAttribute('open')).toBe(false);
    const words = more.querySelector('summary')!.textContent!;
    const actions = [...more.querySelectorAll('a, button')].map((el) => el.textContent);
    expect(actions.slice(1)).toEqual(['Log a trade', 'Edit', 'Remove']);
    expect(actions[0]).toMatch(/plan$/);
    // The closed row names each thing it holds.
    expect(words).toBe(`More${actions.join(', ')}`);
    expect([...area.querySelectorAll('a, button')].filter((el) => !more.contains(el) && /^(Add plan|Edit|Your plan|Log a trade|Remove)/.test(el.textContent ?? ''))).toEqual([]);
  });
});

describe('an opened holding the scan does not carry', () => {
  it('offers no Open on a wide screen either, and says why in its place', () => {
    const { container } = render(<PortfolioView data={{ ...account, signals: [] } as unknown as DashboardData} />);
    const area = opened(container, 'NVDA');
    expect(within(area).queryByRole('link', { name: 'Open NVDA' })).toBeNull();
    expect(area.querySelector('a[href="/tickers/NVDA"]')).toBeNull();
    expect(within(area).getByText('Lyra does not scan NVDA yet, so it has no score to open.')).toBeTruthy();
  });
});

describe('an opened holding on Solo', () => {
  const lotWords = (container: HTMLElement) => container.querySelector('[data-lot-words]')?.textContent;

  it('says the average covers every share, with no count, when shares were typed in before the logged buys', async () => {
    addLocalHolding({ symbol: 'NVDA', quantity: 25, averageBuyPrice: 100 });
    window.localStorage.setItem('lyra.trades.logs', JSON.stringify([
      { ...trade('local-1', 'NVDA'), created_at: '2026-12-10T01:00:00Z' },
      { ...trade('local-2', 'NVDA', { quantity_delta: 5 }), created_at: '2026-12-11T01:00:00Z' },
      { ...trade('local-3', 'NVDA', { status: 'undone' }), created_at: '2026-12-12T01:00:00Z' },
    ]));
    const { container } = render(<PortfolioView data={solo} />);
    await waitFor(() => expect(lotWords(container)).toBe('The average covers every share you hold.'));
  });

  it('says the same, with no count, after the name was sold out and bought again', async () => {
    addLocalHolding({ symbol: 'NVDA', quantity: 10, averageBuyPrice: 100 });
    window.localStorage.setItem('lyra.trades.logs', JSON.stringify([
      { ...trade('local-1', 'NVDA'), created_at: '2026-12-08T01:00:00Z' },
      { ...trade('local-2', 'NVDA', { side: 'sell', quantity_delta: -10 }), created_at: '2026-12-09T01:00:00Z' },
      { ...trade('local-3', 'NVDA', { quantity_delta: 4 }), created_at: '2026-12-10T01:00:00Z' },
      { ...trade('local-4', 'NVDA', { quantity_delta: 6 }), created_at: '2026-12-11T01:00:00Z' },
    ]));
    const { container } = render(<PortfolioView data={solo} />);
    await waitFor(() => expect(lotWords(container)).toBe('The average covers every share you hold.'));
  });

  it('says nothing about the average with a single logged buy', async () => {
    addLocalHolding({ symbol: 'NVDA', quantity: 10, averageBuyPrice: 100 });
    window.localStorage.setItem('lyra.trades.logs', JSON.stringify([trade('local-1', 'NVDA')]));
    const { container } = render(<PortfolioView data={solo} />);
    await waitFor(() => expect(container.querySelector('[data-holding-trades="NVDA"]')?.textContent).toContain('1 logged'));
    expect(lotWords(container)).toBeUndefined();
  });

  it('logs a trade in that holding from a sheet with the ticker filled in', async () => {
    addLocalHolding({ symbol: 'NVDA', quantity: 5, averageBuyPrice: 100 });
    const { container } = render(<PortfolioView data={solo} />);
    await waitFor(() => expect(container.querySelector('[data-holding-trades="NVDA"]')).toBeTruthy());
    expect(container.querySelector('[data-holding-trades="NVDA"]')!.textContent).toContain('None logged');
    fireEvent.click(within(opened(container, 'NVDA')).getByRole('button', { name: 'Log a trade in NVDA' }));
    const sheet = await screen.findByRole('dialog', { name: 'Log a trade' });
    expect((within(sheet).getByLabelText(/Ticker/i) as HTMLInputElement).value).toBe('NVDA');
  });
});
