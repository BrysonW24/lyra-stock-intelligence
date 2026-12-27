// @vitest-environment jsdom
/**
 * holding-what-if-sell-v3.html: "What if you sold some?" for one holding. The drawing's own example is the fixture:
 * 208 CBA.AX at A$158.20, paid A$129.67 a share on 9 Feb 2026, in a book of A$86,400. The page shows what a part
 * would free, the gain before tax, the 12 month date, the name's share now and after, and where the price has been.
 * Nothing on it is placed, and nothing says to sell.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatIfRow, WhatIfSellPage, whatIfKey, whatIfOf } from '@/components/portfolio/WhatIfSell';
import { forgetPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

/** Each test holds a name of its own: the year's prices are kept for the page, so a second test would be answered from the first. */
const lot = (symbol: string, patch: Record<string, unknown> = {}) =>
  ({
    id: `lot-${symbol}`, symbol, quantity: 208, averagePrice: 129.67, currentPrice: 158.2, marketValue: 208 * 158.2,
    portfolioWeight: 38, currency: 'AUD', purchaseDate: '2026-02-09', ...patch,
  }) as unknown as PortfolioHolding;
/** The rest of the drawing's A$86,400, under a name of its own for each test. */
const rest = (symbol: string) =>
  ({ id: `lot-${symbol}`, symbol, quantity: 100, averagePrice: 400, currentPrice: 534.944, marketValue: 53494.4, currency: 'AUD' }) as unknown as PortfolioHolding;
const usd = (symbol: string) =>
  ({ id: `lot-${symbol}`, symbol, quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, currency: 'USD' }) as unknown as PortfolioHolding;

/** Every weekday from 24 Dec 2025 to 23 Dec 2026: a steady rise to a high of 166 on 11 Nov, then an easing to 158.50. */
const YEAR = (() => {
  const dates: string[] = [];
  const closes: number[] = [];
  let place = 0;
  for (let at = Date.parse('2025-12-24T00:00:00Z'); at <= Date.parse('2026-12-23T00:00:00Z'); at += 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 === 0) continue;
    dates.push(day.toISOString().slice(0, 10));
    closes.push(Math.round((120 + place * 0.2 - (place > 230 ? (place - 230) * 0.45 : 0)) * 100) / 100);
    place += 1;
  }
  return { dates, closes };
})();
const json = (body: unknown) => new Response(JSON.stringify(body));
const closesFor = (symbols: string[]) => json({ closes: Object.fromEntries(symbols.map((symbol) => [symbol, YEAR])) });

interface Asked {
  url: string;
  symbols: string[];
  range: string | null;
}
let asked: Asked[] = [];
let closesReply: (symbols: string[]) => Response = closesFor;
let frame: { audPerUsd: number | null; rateSession: string | null } = { audPerUsd: 1.5, rateSession: '2026-12-22' };
const closesAsked = () => asked.filter(({ url }) => url === '/api/holdings/closes');

beforeEach(() => {
  asked = [];
  closesReply = closesFor;
  frame = { audPerUsd: 1.5, rateSession: '2026-12-22' };
  forgetPortfolioFrame();
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    const body = (init?.body ? JSON.parse(init.body) : {}) as { symbols?: string[]; range?: string };
    const symbols = body.symbols ?? [];
    asked.push({ url: String(url), symbols, range: body.range ?? null });
    if (String(url) === '/api/holdings/closes') return closesReply(symbols);
    return json({ ...frame, indices: { USD: null, AUD: null } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIMIT = { pct: 25, own: true };
const PRICE_LINES = ['Price at the last close, Tue 22 Dec, Yahoo Finance.', 'Gain is before tax.'];

function open(holding: PortfolioHolding, patch: Partial<Parameters<typeof WhatIfSellPage>[0]> = {}) {
  const onBack = vi.fn();
  const onAgain = vi.fn();
  const view = render(
    <WhatIfSellPage
      holding={holding}
      book={[holding]}
      base="AUD"
      company="Commonwealth Bank"
      group="Banks"
      limit={LIMIT}
      todayIso="2026-12-23"
      reading={false}
      priceLines={PRICE_LINES}
      backLabel="Back to Portfolio"
      onBack={onBack}
      onAgain={onAgain}
      {...patch}
    />,
  );
  return { ...view, onBack, onAgain };
}
const card = (name: string) => screen.getByRole('region', { name });
/** The levels once they are read: the chart is drawn in the card, not in the unseen copy that keeps its room. */
const levelsDrawn = async () => {
  await waitFor(() => expect(document.querySelector('[data-room-state] [data-price-chart]')).toBeTruthy());
  return document.querySelector('[data-what-if-levels]') as HTMLElement;
};

describe('what a sale of some of a holding would come to', () => {
  it('opens on a fifth, with the shares, what is freed and the gain before tax', async () => {
    const cba = lot('CBA.AX');
    open(cba, { book: [cba, rest('BHP.AX')] });
    const sum = card('What if you sold some?');
    expect(within(sum).getByText('What-if')).toBeTruthy();
    expect(within(sum).getByRole('radio', { name: '20%' }).getAttribute('aria-checked')).toBe('true');
    expect(within(sum).getByText('42 of your shares, at A$158.20')).toBeTruthy();
    expect(within(sum).getByText('Freed').nextElementSibling!.textContent).toBe('A$6,644');
    expect(within(sum).getByText('Gain, before tax').nextElementSibling!.textContent).toBe('A$1,198');
    expect(within(sum).getByText('Before any fee to sell.')).toBeTruthy();
    await levelsDrawn();
  });

  it('works the sum out again for a tenth and for a half', async () => {
    const wbc = lot('WBC.AX');
    open(wbc, { book: [wbc, rest('RIO.AX')] });
    const sum = card('What if you sold some?');
    const share = card('How much is in WBC.AX?');
    expect(await within(share).findByText('33% · limit 25%')).toBeTruthy();

    fireEvent.click(within(sum).getByRole('radio', { name: '50%' }));
    expect(within(sum).getByText('104 of your shares, at A$158.20')).toBeTruthy();
    expect(within(sum).getByText('Freed').nextElementSibling!.textContent).toBe('A$16,453');
    expect(within(sum).getByText('Gain, before tax').nextElementSibling!.textContent).toBe('A$2,967');
    expect(within(share).getByText('24% · limit 25%')).toBeTruthy();

    fireEvent.click(within(sum).getByRole('radio', { name: '10%' }));
    expect(within(sum).getByText('21 of your shares, at A$158.20')).toBeTruthy();
    expect(within(sum).getByText('Freed').nextElementSibling!.textContent).toBe('A$3,322');
    expect(within(share).getByText('36% · limit 25%')).toBeTruthy();
    // The share now does not move with the switch.
    expect(within(share).getByText('38% · limit 25%')).toBeTruthy();
    await levelsDrawn();
  });

  it('opens at its top with a screen reader on the name, and Back is the page’s own', async () => {
    const nab = lot('NAB.AX');
    const { onBack } = open(nab, { backLabel: 'Back to NAB.AX' });
    const name = screen.getByRole('heading', { level: 1, name: 'Commonwealth Bank' });
    expect(document.activeElement).toBe(name);
    expect(screen.getByText('NAB.AX · Banks')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to NAB.AX' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    await levelsDrawn();
  });

  it('says under everything that it is a what-if, that nothing is placed, and where the price is from', async () => {
    const anz = lot('ANZ.AX');
    const { container } = open(anz);
    const foot = [...container.querySelectorAll('[data-source-line]')].map((line) => line.textContent);
    expect(foot).toEqual(['A what-if from your own numbers', 'Nothing is placed', 'Price at the last close, Tue 22 Dec, Yahoo Finance', 'Gain is before tax']);
    expect(screen.getByRole('link', { name: 'How it works' })).toBeTruthy();
    await levelsDrawn();
    // It shows sums. It never says what to do.
    expect(container.textContent).not.toMatch(/\bshould\b|recommend|\bsell now\b|\btime to\b/i);
  });
});

describe('the tax date', () => {
  it('says when 12 months are held, draws how far along that is, and states the rule with its source', async () => {
    open(lot('MQG.AX'));
    const tax = card('Tax date');
    expect(within(tax).getByText('12 months held on Tue 9 Feb 2027, 48 days away.')).toBeTruthy();
    const track = within(tax).getByRole('img', { name: 'Bought 9 Feb 2026, 12 months held on 9 Feb 2027, 317 of 365 days gone' });
    expect((track.querySelector('[data-progress-fill]') as HTMLElement).style.width).toBe('86.8%');
    expect(within(tax).getByText('Bought 9 Feb 2026')).toBeTruthy();
    expect(within(tax).getByText('12 months 9 Feb 2027')).toBeTruthy();
    for (const line of [
      'Counted from your first buy.',
      'After 12 months, the 50% capital gains tax discount can apply to gain made before 1 July 2027.',
      'Gain made from 1 July 2027 gets no discount: the cost is adjusted for inflation instead.',
      'For Australian residents.',
      'Lyra is not a tax adviser.',
    ]) expect(within(tax).getByText(line)).toBeTruthy();
    expect(within(tax).getByText(/^Source: Australian Taxation Office/)).toBeTruthy();
    await levelsDrawn();
  });

  it('is left out, and says why, for a holding with no purchase day: the gain is still worked out', async () => {
    open(lot('WES.AX', { purchaseDate: null }));
    expect(screen.queryByRole('region', { name: 'Tax date' })).toBeNull();
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('No purchase day for WES.AX');
    expect(notice.textContent).toContain('So no tax date can be worked out.');
    expect(screen.getByText('Gain, before tax').nextElementSibling!.textContent).toBe('A$1,198');
    expect(screen.getByRole('link', { name: 'Add the day you bought' }).getAttribute('href')).toBe('/holdings');
    await levelsDrawn();
  });

  it('waits for today’s date before it works one out', async () => {
    open(lot('CSL.AX'), { todayIso: '' });
    expect(screen.queryByRole('region', { name: 'Tax date' })).toBeNull();
    await levelsDrawn();
  });
});

describe('a holding with no cost saved', () => {
  it('says the gain is not known, and offers the way to add the price', async () => {
    open(lot('TLS.AX', { averagePrice: 0 }));
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('No cost saved for TLS.AX');
    expect(notice.textContent).toContain('So no gain can be worked out.');
    expect(screen.getByText('Gain').nextElementSibling!.textContent).toBe('Not known');
    expect(screen.getByText('Freed').nextElementSibling!.textContent).toBe('A$6,644');
    expect(screen.getByRole('link', { name: 'Add the price you paid' }).getAttribute('href')).toBe('/holdings');
    await levelsDrawn();
  });

  it('says both in one notice when the day is missing too', async () => {
    open(lot('WOW.AX', { averagePrice: 0, purchaseDate: null }));
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('No purchase day or cost saved for WOW.AX');
    expect(notice.textContent).toContain('So no gain and no tax date can be worked out.');
    expect(screen.getByRole('link', { name: 'Add the day and the price' })).toBeTruthy();
    await levelsDrawn();
  });
});

describe('the name’s share of the shares held', () => {
  it('shows which name the bars measure when another holding overtakes it', async () => {
    const msft = lot('MSFT', { quantity: 10, averagePrice: 300, currentPrice: 466.63, marketValue: 4666.30, currency: 'USD' });
    const amd = lot('AMD', { quantity: 5, currentPrice: 481.10, marketValue: 2405.50, currency: 'USD' });
    open(msft, { company: 'Microsoft', book: [msft, amd], base: 'USD', limit: { pct: 20, own: false } });
    const sum = card('What if you sold some?');
    const share = card('How much is in MSFT?');
    expect(await within(share).findByText('66% · limit 20%')).toBeTruthy();
    expect(within(share).queryByText(/AMD/)).toBeNull();
    fireEvent.click(within(sum).getByRole('radio', { name: '50%' }));
    expect(within(sum).getByText('Freed').nextElementSibling!.textContent).toBe('US$2,333');
    expect(within(share).getByRole('heading', { name: 'How much is in MSFT?' })).toBeTruthy();
    expect(within(share).getByText('49% · limit 20%')).toBeTruthy();
    expect(within(share).getByText('AMD would be your largest holding at 51%.')).toBeTruthy();
    fireEvent.click(within(sum).getByRole('radio', { name: '10%' }));
    expect(within(share).queryByText(/AMD/)).toBeNull();
    await levelsDrawn();
  });

  it('draws no percentage after the only whole share is sold', async () => {
    open(lot('ONE.AX', { quantity: 1, marketValue: 158.2 }));
    const share = card('How much is in ONE.AX?');
    expect(await within(share).findByText('No shares would remain after the sale.')).toBeTruthy();
    expect(within(share).getAllByRole('img')).toHaveLength(1);
    expect(within(share).queryByText('0% · limit 25%')).toBeNull();
    await levelsDrawn();
  });

  it('draws now over after on one scale, each against the reader’s limit', async () => {
    const cba = lot('COL.AX');
    open(cba, { book: [cba, rest('FMG.AX')] });
    const share = card('How much is in COL.AX?');
    expect(await within(share).findByText('38% · limit 25%')).toBeTruthy();
    expect(within(share).getByText('33% · limit 25%')).toBeTruthy();
    const tracks = within(share).getAllByRole('img');
    expect(tracks.map((track) => track.getAttribute('aria-label'))).toEqual([
      'COL.AX is 38% of the shares you hold now, against a limit of 25%',
      'COL.AX would be 33% of the shares you hold after the sale, against a limit of 25%',
    ]);
    // Twice the limit is the full width, so the limit is the mark in the middle of both bars.
    expect(tracks.map((track) => (track.querySelector('[data-progress-fill]') as HTMLElement).style.width)).toEqual(['76.2%', '65.9%']);
    expect(tracks.map((track) => (track.querySelector('[data-progress-tick]') as HTMLElement).style.left)).toEqual(['50%', '50%']);
    expect(within(share).getByText('Your limit')).toBeTruthy();
    expect(within(share).getByText('These percentages exclude cash, including the sale proceeds.')).toBeTruthy();
    expect(share.querySelector('[data-rate-from]')).toBeNull();
    await levelsDrawn();
  });

  it('draws Now in amber only while the name is past the limit', async () => {
    const stock = lot('TCL.AX');
    open(stock, { book: [stock, rest('AMC.AX')], limit: { pct: 60, own: true } });
    const share = card('How much is in TCL.AX?');
    expect(await within(share).findByText('38% · limit 60%')).toBeTruthy();
    expect(share.querySelectorAll('[data-progress-fill].bg-accent')).toHaveLength(0);
    cleanup();
    open(stock, { book: [stock, rest('AMC.AX')] });
    await within(card('How much is in TCL.AX?')).findByText('38% · limit 25%');
    expect(card('How much is in TCL.AX?').querySelectorAll('[data-progress-fill].bg-accent')).toHaveLength(1);
    await levelsDrawn();
  });

  it('says whose limit is drawn when the reader set none', async () => {
    const stock = lot('QBE.AX');
    open(stock, { book: [stock, rest('ORG.AX')], limit: { pct: 20, own: false } });
    const share = card('How much is in QBE.AX?');
    expect(await within(share).findByText('Lyra’s usual limit')).toBeTruthy();
    expect(within(share).getByText('Lyra has no limit of yours here, so its usual 20% is drawn.')).toBeTruthy();
    await levelsDrawn();
  });

  it('says the exchange rate and where it is from when a holding in another currency is counted', async () => {
    const stock = lot('SUN.AX');
    open(stock, { book: [stock, usd('NVDA')] });
    const share = card('How much is in SUN.AX?');
    expect(await within(share).findByText('Converted at 1.5 AUD per USD (European Central Bank, Tue 22 Dec)')).toBeTruthy();
    expect(within(share).getByText('Worked out by Lyra from euro rates')).toBeTruthy();
    await levelsDrawn();
  });

  it('says so in words when a holding cannot be counted, and draws no bars', async () => {
    frame = { audPerUsd: null, rateSession: null };
    const stock = lot('IAG.AX');
    open(stock, { book: [stock, usd('AMD')] });
    const share = card('How much is in IAG.AX?');
    expect(await within(share).findByText('One of your holdings has no checked price or exchange rate, so its share cannot be worked out.')).toBeTruthy();
    expect(within(share).queryAllByRole('img')).toEqual([]);
    await levelsDrawn();
  });
});

describe('where the price has been', () => {
  it('draws the year with a dashed line for each level, and names each level in a row under it', async () => {
    const stock = lot('ALL.AX');
    open(stock);
    expect(screen.getByText('Reading the daily prices')).toBeTruthy();
    const levels = await levelsDrawn();
    const state = levels.querySelector('[data-room-state]') as HTMLElement;
    expect([...state.querySelectorAll('[data-level]')].map((line) => line.getAttribute('data-level'))).toEqual(['166', '162.915', '129.67']);
    // Each line has its name in the margin, highest first.
    expect([...state.querySelectorAll('[data-level-name]')].map((name) => name.textContent)).toEqual(['High', '50-day', 'Paid']);
    expect(within(state).getByRole('img').getAttribute('aria-label')).toBe(
      'ALL.AX daily closes over the last year, from A$120.00 on 24 Dec 2025 to A$158.50 on 23 Dec 2026; its highest close A$166.00 on 11 Nov 2026; its 50-day line A$162.92',
    );
    expect(within(state).getByText('Daily closes over the last year, to Wed 23 Dec: Yahoo Finance')).toBeTruthy();
    expect(within(levels).getByText('Where the price has been.')).toBeTruthy();
    expect(within(levels).getByText('Not where it will go.')).toBeTruthy();

    const rows = within(levels).getByRole('region', { name: 'Price levels for ALL.AX' });
    expect([...rows.querySelectorAll('li')].map((row) => row.textContent)).toEqual([
      'A$166.00: its highest close in 12 monthsReached once, on 11 Nov',
      'A$162.92: its 50-day linePrice has closed below it for 18 days',
      'A$129.67: the price you paid9 Feb 2026',
    ]);
    // A year of closes, asked for once, under the page's own key.
    expect(closesAsked().map(({ range, symbols }) => [range, symbols])).toEqual([['1y', ['ALL.AX']]]);
  });

  it('leads to the alert form with the name ready', async () => {
    open(lot('REA.AX'));
    const levels = await levelsDrawn();
    // One row, and it does not promise to carry the price across.
    const link = within(levels).getByRole('link', { name: /^Set an alert/ });
    expect(link.textContent).toBe('Set an alertYou type the price, such as its high of A$166.00');
    expect(link.getAttribute('href')).toBe('/watchlist#watch-rule');
    expect(within(levels).getAllByText(/Set an alert/)).toHaveLength(1);
  });

  it('says so when the daily prices cannot be read, and reads them again on Try again', async () => {
    closesReply = () => new Response('', { status: 500 });
    open(lot('XRO.AX'));
    const failed = await screen.findByRole('alert');
    expect(failed.textContent).toContain('The daily prices could not be read');
    expect(failed.textContent).toContain('So no levels are drawn.');
    expect(document.querySelector('[data-room-state] [data-price-chart]')).toBeNull();
    expect(screen.queryByRole('link', { name: /^Set an alert/ })).toBeNull();
    // The sum above does not wait on the levels.
    expect(screen.getByText('42 of your shares, at A$158.20')).toBeTruthy();

    closesReply = closesFor;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await levelsDrawn();
    expect(closesAsked()).toHaveLength(2);
  });
});

describe('a holding with nothing to work out', () => {
  it('says the price could not be read, with the last day it was, and asks for nothing more', async () => {
    const { onAgain } = open(lot('JBH.AX', { currentPrice: Number.NaN, marketValue: Number.NaN, priceBarDay: '2026-12-22' }));
    const notice = screen.getByRole('alert');
    expect(notice.textContent).toContain('The price could not be read');
    expect(notice.textContent).toContain('So no what-if is worked out.');
    expect(notice.textContent).toContain('Last price read Tue 22 Dec.');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('region', { name: 'How much is in JBH.AX?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onAgain).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    expect(closesAsked()).toEqual([]);
  });

  it('says so for a share count a split left in doubt', () => {
    open(lot('SEK.AX', { splitUnclear: true }));
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('The share count is unclear after a split');
    expect(notice.textContent).toContain('So no what-if is worked out.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('keeps a card’s room while the price is read, with no figure in it', () => {
    open(lot('CAR.AX', { currentPrice: Number.NaN, marketValue: Number.NaN }), { reading: true });
    const waiting = card('What if you sold some?');
    expect(waiting.getAttribute('aria-busy')).toBe('true');
    expect(within(waiting).getByText('Reading the price')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the way in', () => {
  it('is one row, the whole of it a button that opens this holding’s what-if', () => {
    const onOpen = vi.fn();
    const { container } = render(<WhatIfRow card symbol="CBA.AX" holdingKey="lot-CBA.AX" onOpen={onOpen} />);
    expect(screen.getByText('What if you sold some?')).toBeTruthy();
    expect(screen.getByText('What it would free, the gain and the tax date')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'What if you sold some CBA.AX' });
    // Named as a way into a page, so Back brings the keyboard to it again.
    expect(button.getAttribute('data-open-holding')).toBe('what-if:lot-CBA.AX');
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('what-if:lot-CBA.AX');
    expect((container.firstElementChild as HTMLElement).className).toContain('min-h-[52px]');
  });

  it('keeps its key apart from a holding’s own and a name’s fall', () => {
    expect(whatIfKey('lot-CBA.AX')).toBe('what-if:lot-CBA.AX');
    expect(whatIfOf('what-if:lot-CBA.AX')).toBe('lot-CBA.AX');
    expect(whatIfOf('lot-CBA.AX')).toBeNull();
    expect(whatIfOf('fall:CBA.AX')).toBeNull();
    expect(whatIfOf(null)).toBeNull();
  });
});
