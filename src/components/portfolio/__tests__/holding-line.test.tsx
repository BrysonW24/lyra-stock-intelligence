// @vitest-environment jsdom
/**
 * portfolio-holding-v3.html: an opened holding draws the share's own line against the price paid, in the colour the
 * holding keeps on Portfolio, with a mark where it was bought and on each dividend. It asks for its prices once, and
 * under a row of a list only when that row is opened.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoldingLine } from '@/components/portfolio/HoldingLine';
import { RowOpener } from '@/components/ScreenKitOpen';
import { forgetPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

/** Each test holds a name of its own: the reads are kept for the page, so a second test would be answered from the first. */
const lot = (symbol: string, patch: Record<string, unknown> = {}) =>
  ({
    id: `lot-${symbol}`, symbol, quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, unrealisedPnl: 500,
    unrealisedPnlPercent: 50, portfolioWeight: 100, currency: 'USD', purchaseDate: '2026-11-03', ...patch,
  }) as unknown as PortfolioHolding;

const DAYS: Array<[string, number]> = [
  ['2026-11-02', 95], ['2026-11-03', 100], ['2026-11-10', 110], ['2026-11-17', 105], ['2026-11-24', 112],
  ['2026-12-01', 120], ['2026-12-08', 130], ['2026-12-15', 140], ['2026-12-23', 150],
];
const json = (body: unknown) => new Response(JSON.stringify(body));
const closesFor = (symbols: string[]) =>
  json({ closes: Object.fromEntries(symbols.map((symbol) => [symbol, { dates: DAYS.map(([day]) => day), closes: DAYS.map(([, close]) => close) }])) });

interface Asked {
  url: string;
  symbols: string[];
  range: string | null;
}
let asked: Asked[] = [];
let closesReply: (symbols: string[]) => Response = closesFor;
/** The ex-dates every name paid on. Null is a dividend history that could not be read. */
let paid: string[] | null = ['2026-12-01'];
const closesAsked = () => asked.filter(({ url }) => url === '/api/holdings/closes');

beforeEach(() => {
  asked = [];
  closesReply = closesFor;
  paid = ['2026-12-01'];
  forgetPortfolioFrame();
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    const body = (init?.body ? JSON.parse(init.body) : {}) as { symbols?: string[]; range?: string };
    const symbols = body.symbols ?? [];
    asked.push({ url: String(url), symbols, range: body.range ?? null });
    if (String(url) === '/api/holdings/closes') return closesReply(symbols);
    if (String(url) === '/api/holdings/actions') {
      if (paid === null) return new Response('', { status: 500 });
      return json({ actions: Object.fromEntries(symbols.map((symbol) => [symbol, { currency: 'USD', splits: [], closes: {}, dividends: (paid ?? []).map((exDate) => ({ exDate, amount: 0.5 })) }])) });
    }
    return json({ audPerUsd: 1.5, rateSession: null, indices: { USD: null, AUD: null } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** What the card shows once it has read: the chart is drawn in it, not in the unseen copy that keeps its room. */
const drawn = async () => {
  await waitFor(() => expect(document.querySelector('[data-room-state] [data-price-chart]')).toBeTruthy());
  return document.querySelector('[data-room-state]') as HTMLElement;
};
const attrs = (within_: HTMLElement, name: string) => [...within_.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name));

describe("an opened holding's line", () => {
  it('is the share since it was bought, in its own colour, against the price paid, with its marks', async () => {
    const nvda = lot('NVDA');
    render(<HoldingLine holding={nvda} book={[nvda]} account={false} />);
    expect(screen.getByText('Reading the daily prices')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Since bought' }).getAttribute('aria-checked')).toBe('true');

    const state = await drawn();
    expect(state.querySelector('[data-line]')!.getAttribute('class')).toContain('stroke-series-1');
    expect(state.querySelector('[data-price-chart]')!.className).toContain('h-[176px]');
    // The price paid is dashed, and the space between it and the line is washed on both sides of it.
    expect(attrs(state, 'data-level')).toEqual(['100']);
    expect(attrs(state, 'data-wash')).toEqual(['ahead', 'behind']);
    expect(attrs(state, 'data-pin')).toEqual(['buy', 'dividend']);
    expect(within(state).getByText('Price you paid, US$100.00')).toBeTruthy();
    expect(within(state).getByText('Since you bought, to Wed 23 Dec.')).toBeTruthy();
    expect(within(state).getByText('Daily closes: Yahoo Finance')).toBeTruthy();
    expect(within(state).getByRole('img').getAttribute('aria-label')).toBe(
      'NVDA since you bought, from US$100.00 on 3 Nov 2026 to US$150.00 on 23 Dec 2026; the dashed line is the price you paid, US$100.00; marks for 1 purchase, 1 dividend',
    );
    // Five years of closes, asked for once.
    expect(closesAsked().map(({ range }) => range)).toEqual(['5y']);
  });

  it('says so in words when the daily prices cannot be read, and draws nothing', async () => {
    closesReply = () => new Response('', { status: 500 });
    const amd = lot('AMD');
    render(<HoldingLine holding={amd} book={[amd]} account={false} />);
    expect(await screen.findByText('The daily prices could not be read just now.')).toBeTruthy();
    expect(screen.getByText('So no line is drawn.')).toBeTruthy();
    expect(document.querySelector('[data-room-state] [data-price-chart]')).toBeNull();
  });

  it('still draws the line with no cost saved, with no dashed line and a way to add the price', async () => {
    const tsm = lot('TSM', { averagePrice: 0 });
    render(<HoldingLine holding={tsm} book={[tsm]} account={false} canEdit />);
    const state = await drawn();
    expect(attrs(state, 'data-level')).toEqual([]);
    expect(attrs(state, 'data-wash')).toEqual([]);
    expect(within(state).getByRole('img').getAttribute('aria-label')).not.toContain('dashed');
    expect(within(state).getByText('No price paid is saved for this holding.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add the price you paid for TSM' }).getAttribute('href')).toBe('/holdings');
  });

  it('offers no way to add the price on a holding nobody can change', async () => {
    const asml = lot('ASML', { averagePrice: 0 });
    render(<HoldingLine holding={asml} book={[asml]} account={false} />);
    await drawn();
    expect(screen.queryByRole('link', { name: /Add the price you paid/ })).toBeNull();
  });

  it("says nothing as if the reader held Look around's sample", async () => {
    const orcl = lot('ORCL');
    render(<HoldingLine holding={orcl} book={[orcl]} account={false} sample />);
    const state = await drawn();
    expect(within(state).getByText('Price paid, US$100.00')).toBeTruthy();
    expect(within(state).getByText('Since it was bought, to Wed 23 Dec.')).toBeTruthy();
    // The whole card, the unseen copy that keeps its room included.
    expect(document.querySelector('[data-holding-line="ORCL"]')!.textContent).not.toMatch(/\b[Yy]ou(r|rs)?\b/);
  });

  it('reads the shorter period when it is picked, and says which it is', async () => {
    const msft = lot('MSFT');
    render(<HoldingLine holding={msft} book={[msft]} account={false} />);
    await drawn();
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(await screen.findByText('Over 1 month, to Wed 23 Dec.')).toBeTruthy();
    expect(closesAsked().map(({ range }) => range)).toEqual(['5y', '1y']);
    // The purchase was before the month began, so the month has no buy mark.
    expect(attrs(document.querySelector('[data-room-state]') as HTMLElement, 'data-pin')).toEqual(['dividend']);
  });
});

describe('what the line leaves out', () => {
  it('says how many dividends have no mark, because the newest crowd them out', async () => {
    paid = ['2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15'];
    const crm = lot('CRM');
    render(<HoldingLine holding={crm} book={[crm]} account={false} />);
    const state = await drawn();
    const drawnPins = attrs(state, 'data-pin').filter((kind) => kind === 'dividend').length;
    expect(drawnPins).toBeGreaterThan(0);
    expect(drawnPins).toBeLessThan(6);
    expect(within(state).getByText(`${6 - drawnPins} of 6 dividends have no mark, because another mark is too close.`)).toBeTruthy();
  });

  it('says the dividends could not be read, in place of drawing none and saying nothing', async () => {
    paid = null;
    const ibm = lot('IBM');
    render(<HoldingLine holding={ibm} book={[ibm]} account={false} />);
    const state = await drawn();
    expect(attrs(state, 'data-pin')).toEqual(['buy']);
    expect(within(state).getByText('The dividends could not be read, so none is marked.')).toBeTruthy();
  });

  it('says a company is no longer covered, not that a price is on its way', async () => {
    const gone = lot('GONE', { retired: true, currentPrice: Number.NaN, marketValue: Number.NaN });
    render(<HoldingLine holding={gone} book={[gone]} account={false} />);
    expect(await screen.findByText('This company is no longer covered.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('no price yet');
  });
});

describe('under a row of a list', () => {
  it('asks for nothing until the row is opened, then keeps what it read', async () => {
    const avgo = lot('AVGO');
    render(<ul><li className="relative"><RowOpener label="AVGO details"><HoldingLine holding={avgo} book={[avgo]} account={false} /></RowOpener></li></ul>);
    expect(asked).toEqual([]);
    expect(document.querySelector('[data-holding-line]')).toBeNull();

    const row = screen.getByRole('button', { name: 'AVGO details' });
    fireEvent.click(row);
    await drawn();
    expect(closesAsked()).toHaveLength(1);

    // Closed and opened again: the line is still there, and nothing is asked for a second time.
    fireEvent.click(row);
    fireEvent.click(row);
    expect(document.querySelector('[data-room-state] [data-price-chart]')).toBeTruthy();
    expect(closesAsked()).toHaveLength(1);
  });
});
