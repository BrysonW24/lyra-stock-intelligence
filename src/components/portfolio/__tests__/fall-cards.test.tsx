// @vitest-environment jsdom
/** How far down from the top, on the page: what it asks, what it saves, what it opens and every state it can be in. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FallCards, NameFallCard, NameFallPage } from '@/components/portfolio/FallCards';
import { TickerLeadChart } from '@/components/tickers/TickerLeadChart';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn() }));

const closes = vi.mocked(requestHoldingCloses);
const LAST = Date.parse(new Date().toISOString().slice(0, 10));
const DATES = Array.from({ length: 300 }, (_, at) => new Date(LAST - (299 - at) * 86_400_000).toISOString().slice(0, 10));
const line = (last: number, low = last) => ({ dates: DATES, closes: DATES.map((_, at) => (at === 150 ? low : at > 280 ? last : 100)), lastDayFinished: true });
const held = (symbol: string, patch: Partial<PortfolioHolding> = {}): PortfolioHolding =>
  ({ symbol, quantity: 10, averagePrice: 100, currentPrice: 100, marketValue: 1000, currency: 'USD', purchaseDate: DATES[0], ...patch }) as PortfolioHolding;
const BOOK = [held('NWR'), held('OAK')];

/** The limit route, answering with what it is given and then with what it was sent. */
let saved: { ok: boolean; limitPct?: number | null; unavailable?: boolean };
const sent: Array<{ method: string; body: unknown }> = [];
beforeEach(() => {
  saved = { ok: true, limitPct: null };
  sent.length = 0;
  vi.mocked(requestPortfolioFrame).mockResolvedValue({ audPerUsd: 1.5, rateSession: null, indices: { USD: null, AUD: null } });
  closes.mockResolvedValue({ NWR: line(100, 92), OAK: line(100, 92) });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method !== 'GET') sent.push({ method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null });
    if (init.method === 'PUT' && saved.ok) saved = { ok: true, ...JSON.parse(String(init.body)) };
    if (init.method === 'DELETE') saved = { ok: true, limitPct: null };
    return { ok: true, json: async () => saved };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const onOpen = vi.fn();
const show = (holdings = BOOK, account = true) =>
  render(<FallCards holdings={holdings} account={account} currency="USD" nowOf={() => ({ price: 'US$100.00', move: { text: '+0.8% today', tone: 'up' } })} onOpen={onOpen} />);
const yours = () => screen.getByRole('region', { name: 'How far below your peak' });

describe('the limit', () => {
  it('asks when there is none, starts empty, refuses what is not a limit, saves, changes and removes', async () => {
    const { container } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Set it' }));
    expect(container.querySelector('[data-line="limit"]')).toBeNull();
    const box = () => screen.getByRole('textbox', { name: 'Percent below your peak' }) as HTMLInputElement;
    expect(box().value).toBe('');
    expect(box().placeholder).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter a whole number from 1 to 90.')).toBeTruthy();
    expect(sent).toEqual([]);

    fireEvent.change(box(), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await within(yours()).findByText('Your limit is -20%')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([{ method: 'PUT', body: { limitPct: 20 } }]);
    expect(within(yours()).getByRole('img').querySelector('[data-line="limit"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Set it' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Change your limit' }));
    expect(box().value).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: 'Remove my limit' }));
    expect(await screen.findByRole('button', { name: 'Set it' })).toBeTruthy();
    expect(sent[1]!.method).toBe('DELETE');
  });

  it('keeps the sheet open and says so when it did not save', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Set it' }));
    saved = { ok: false };
    fireEvent.change(screen.getByRole('textbox', { name: 'Percent below your peak' }), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not save. Try again.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('draws the fall and asks for nothing while there is nowhere to keep one', async () => {
    saved = { ok: false, unavailable: true };
    show();
    expect(await screen.findByText('-8.0%')).toBeTruthy();
    expect(screen.getByText("Your own limit can't be saved yet, so none is drawn.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set it' })).toBeNull();
  });

  it('stays in this browser without an account', async () => {
    window.localStorage.setItem('lyra.fall.limit', '20');
    show(BOOK, false);
    expect(await screen.findByText('Your limit is -20%')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the states', () => {
  it('says under the chart that currency moves are left out, for a book in two currencies only', async () => {
    const { unmount } = show([held('NWR'), held('OAK', { currency: 'AUD' })]);
    expect(await screen.findByText('-8.0%')).toBeTruthy();
    expect(yours().textContent).toContain('Currency moves are left out.');
    unmount();
    show();
    expect(await screen.findByText('-8.0%')).toBeTruthy();
    expect(yours().textContent).not.toContain('Currency moves');
  });

  it('past the limit says so once, and opens the name that lost most', async () => {
    saved = { ok: true, limitPct: 20 };
    closes.mockResolvedValue({ NWR: line(60), OAK: line(90) });
    show();
    expect(await screen.findByText('-25.0%')).toBeTruthy();
    expect(within(yours()).getAllByText(/Past your 20% limit since/)).toHaveLength(1);
    expect(screen.getByText('To get back to your peak').closest('li')!.textContent).toContain('+33.3%');
    fireEvent.click(screen.getByRole('button', { name: /NWR did most of it/ }));
    expect(onOpen).toHaveBeenCalledWith('NWR');
  });

  it('says the prices did not load, draws nothing, and tries again', async () => {
    closes.mockResolvedValueOnce(null);
    show();
    expect(await screen.findByText('Your past prices did not load.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Each name, below its own peak' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('-8.0%')).toBeTruthy();
  });

  it('with no purchase dates has no line, says why, and still draws each name', async () => {
    show([held('NWR', { purchaseDate: undefined }), held('OAK', { purchaseDate: undefined })]);
    expect(await screen.findByText('There is no line for your holdings yet.')).toBeTruthy();
    expect(screen.getByText('Not in the line: NWR and OAK (no purchase date).')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open NWR to add its purchase date' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Your names' })).getAllByRole('button')).toHaveLength(2);
  });

  it('is busy while it reads', async () => {
    show();
    expect(yours().getAttribute('aria-busy')).toBe('true');
    await waitFor(() => expect(yours().getAttribute('aria-busy')).toBeNull());
  });

  it('keeps a saved limit changeable while there is no line to draw it on', async () => {
    saved = { ok: true, limitPct: 20 };
    const short = { dates: DATES.slice(-6), closes: [100, 100, 99, 98, 99, 98], lastDayFinished: true };
    closes.mockResolvedValue({ NWR: short, OAK: short });
    show([held('NWR', { purchaseDate: DATES[294] }), held('OAK', { purchaseDate: DATES[294] })]);
    expect(await screen.findByText('6 days of prices so far')).toBeTruthy();
    expect(screen.getByText('Your limit is -20%')).toBeTruthy();
    cleanup();
    show([held('NWR', { purchaseDate: undefined })]);
    expect(await screen.findByText('There is no line for your holdings yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change your limit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove my limit' }));
    await waitFor(() => expect(screen.queryByText('Your limit is -20%')).toBeNull());
  });
});

describe('the names', () => {
  it('opens a name from its tile, and shows the first six of many', async () => {
    const many = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'];
    closes.mockResolvedValue(Object.fromEntries(many.map((symbol) => [symbol, line(98, 89)])));
    show(many.map((symbol) => held(symbol)));
    const list = await screen.findByRole('list', { name: 'Your names' });
    expect(within(list).getAllByRole('button')).toHaveLength(6);
    expect(within(list).getAllByRole('button')[0]!.textContent).toContain('2.0% below, 11% at worst');
    fireEvent.click(within(list).getAllByRole('button')[0]!);
    expect(onOpen).toHaveBeenCalledWith('AAA');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 8' }));
    expect(within(list).getAllByRole('button')).toHaveLength(8);
  });

  it('one name without a quote still identifies the chart that did not load', async () => {
    closes.mockResolvedValue({ GONE: null });
    render(<NameFallPage symbol="GONE" now={{ price: null, move: null }} currency="USD" account onBack={vi.fn()} />);
    expect(await screen.findByText("Lyra could not load the chart of GONE's fall from its peak.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('limits a failed read to the peak chart, keeps the quote and retries the chart', async () => {
    closes.mockResolvedValueOnce({ NWR: null });
    render(<NameFallPage symbol="NWR" now={{ price: 'US$100.00', move: null }} currency="USD" account onBack={vi.fn()} />);
    const card = within(screen.getByRole('region', { name: 'NWR below its own peak' }));
    expect(await card.findByText("Lyra could not load the chart of NWR's fall from its peak.")).toBeTruthy();
    expect(screen.getByText('US$100.00')).toBeTruthy();
    expect(card.queryByRole('img')).toBeNull();
    fireEvent.click(card.getByRole('button', { name: 'Try again' }));
    expect(await card.findByRole('img')).toBeTruthy();
    expect(card.queryByRole('alert')).toBeNull();
  });

  it("one name opened: the heading's price keeps its own source and day beside the fall's, and is not said twice when they match", async () => {
    closes.mockResolvedValue({ NWR: line(98, 89) });
    const page = (over: Partial<PortfolioHolding>) => {
      cleanup();
      const mine = held('NWR', { currentPrice: 80, marketValue: 800, priceFinal: true, ...over });
      render(<NameFallPage symbol="NWR" now={{ price: 'US$80.00', move: null, held: mine }} currency="USD" account onBack={vi.fn()} />);
    };
    const said = () => [...document.querySelectorAll('[data-source-line]')].map((one) => one.textContent);
    page({ priceSource: 'EODHD', priceBarDay: '2026-11-13' });
    await screen.findByRole('list', { name: 'NWR and its peak' });
    expect(said()[0]).toMatch(/^Share prices: EODHD, Fri 13 Nov's close/);
    expect(said()[1]).toMatch(/^The fall: Yahoo Finance, .+ close/);
    const day = line(98, 89).dates.at(-1)!;
    page({ priceBarDay: day });
    await screen.findByRole('list', { name: 'NWR and its peak' });
    expect(document.body.textContent).toContain('Prices: Yahoo Finance');
    expect(document.body.textContent).not.toMatch(/Share prices|The fall:/);
  });

  it('one name opened: says where the price in the heading is from while its past prices are read, and when they could not be', async () => {
    let answer: (read: null) => void = () => undefined;
    closes.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const mine = held('NWR', { currentPrice: 80, marketValue: 800, priceSource: 'EODHD', priceBarDay: '2026-11-16', priceFinal: true });
    const page = (over: { price?: string | null; held?: PortfolioHolding | null } = {}) => <NameFallPage symbol="NWR" now={{ price: 'US$80.00', move: null, held: mine, ...over }} currency="USD" account onBack={vi.fn()} />;
    const { rerender } = render(page());
    expect(screen.getByText(/^Share prices: EODHD, Mon 16 Nov's close/)).toBeTruthy();
    answer(null);
    expect(await screen.findByText("Lyra could not load the chart of NWR's fall from its peak.")).toBeTruthy();
    expect(screen.getByText(/^Share prices: EODHD, Mon 16 Nov's close/)).toBeTruthy();
    // No price in the heading, or a made-up one: there is nothing to credit.
    rerender(page({ price: null }));
    expect(screen.queryByText(/Share prices/)).toBeNull();
    rerender(page({ held: null }));
    expect(screen.queryByText(/Share prices/)).toBeNull();
  });

  it('retries only the missing five-year history and leaves the working stock chart, selected range and both levels mounted', async () => {
    const series = { currency: 'USD', points: [
      { date: '2026-09-23', value: 110 },
      { date: '2026-11-23', value: 100 },
      { date: '2026-12-23', value: 90 },
    ] };
    closes.mockResolvedValueOnce({ NWR: null }).mockResolvedValueOnce({ NWR: line(90) });
    render(<><TickerLeadChart symbol="NWR" series={series} accountLevel={95} paid={105} /><NameFallCard symbol="NWR" currency="USD" account /></>);
    const panel = within(screen.getByRole('region', { name: 'NWR below its own peak' }));
    const chart = within(screen.getByTestId('ticker-lead-chart'));
    await panel.findByText("Lyra could not load the chart of NWR's fall from its peak.");
    fireEvent.click(chart.getByRole('radio', { name: '3M' }));
    const priceLine = chart.getByRole('img', { name: /with your level US\$95.00, you paid US\$105.00/ });
    fireEvent.click(panel.getByRole('button', { name: 'Try again' }));
    expect(await panel.findByRole('img')).toBeTruthy();
    expect(chart.getByRole('img')).toBe(priceLine);
    expect(chart.getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true');
    expect(closes).toHaveBeenCalledTimes(2);
  });

  it('names the actual price used for the fall when the heading has a different quote', async () => {
    closes.mockResolvedValue({ 'CBA.AX': { dates: ['2026-12-16', '2026-12-18'], closes: [169.56, 133.28], lastDayFinished: true } });
    const mine = held('CBA.AX', { priceAsOf: '2026-12-17T05:10:00Z', priceBarDay: '2026-12-17', priceFinal: true, currency: 'AUD', currentPrice: 161.10 });
    render(<NameFallPage symbol="CBA.AX" now={{ held: mine, price: 'A$161.10', move: null }} currency="AUD" account onBack={vi.fn()} />);
    expect(await screen.findByText('-21.4%')).toBeTruthy();
    expect(screen.getByText('Closing price on 18 Dec 2026 · A$133.28')).toBeTruthy();
    expect(screen.getByText('Its peak').closest('li')!.textContent).toContain('A$169.56');
    expect(screen.getByText('A$161.10')).toBeTruthy();
    expect(screen.getByText(/Thu 17 Dec/)).toBeTruthy();
  });

  it('one name opened: where it is, its peak, the rise back, your note, and the way back', async () => {
    const onBack = vi.fn();
    saved = { ok: true, limitPct: 20 };
    closes.mockResolvedValue({ NWR: line(80, 70) });
    render(<NameFallPage symbol="NWR" now={{ company: 'Northwind Robotics', price: 'US$80.00', move: null }} currency="USD" account reason="Made-up reason" onBack={onBack} />);
    expect(await screen.findByText('-20.0%')).toBeTruthy();
    expect(screen.queryByText(/Share prices/)).toBeNull();
    expect(screen.getByText(/^It went past 20% in /)).toBeTruthy();
    expect(screen.getByText('To get back there').closest('li')!.textContent).toContain('+25.0%');
    expect(screen.getByText('Made-up reason')).toBeTruthy();
    expect(within(screen.getByRole('radiogroup', { name: 'Period of the fall' })).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['6M', '1Y', '5Y']);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Portfolio' }));
    expect(onBack).toHaveBeenCalled();
  });
});
