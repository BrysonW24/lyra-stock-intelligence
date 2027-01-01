// @vitest-environment jsdom
/**
 * /subscribe as circle-subscribe-v3.html draws it: a sample read on the opening, a row with a price for each name
 * typed, the first week after joining, and the wait for Telegram. What the form sends never depends on a price.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstWeek } from '@/components/subscribe/FirstWeek';
import { SubscribeForm } from '@/components/subscribe/SubscribeForm';
import { nextBriefingEvenings } from '@/lib/briefing-schedule';

const NOW = new Date('2026-12-23T22:30:00Z');
type Asked = { url: string; body: { symbol?: string; symbols?: string[]; holdings?: string[] }; init: RequestInit };
let asked: Asked[];
let quotes: Record<string, object | 'failed'>;

const dates = ['2026-10-01', '2026-11-24', '2026-12-08', '2026-12-23'];
const QUOTES: Record<string, object> = {
  NVDA: { valid: true, symbol: 'NVDA', name: 'NVIDIA', price: 182.4, currency: 'USD', changePercent: 1.8, sessionDate: '2026-12-23' },
  CBA: { valid: true, symbol: 'CBA.AX', name: 'Commonwealth Bank', price: 150, currency: 'AUD', changePercent: -1.2, sessionDate: '2026-12-23' },
  ZZZZ: { valid: false, symbol: 'ZZZZ', notFound: true },
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  asked = [];
  quotes = { ...QUOTES };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    asked.push({ url, body, init });
    if (url === '/api/ticker-lookup') {
      const quote = quotes[body.symbol] ?? { valid: false };
      return quote === 'failed' ? new Response('{}', { status: 429 }) : Response.json(quote);
    }
    if (url === '/api/holdings/closes') return Response.json({ closes: Object.fromEntries(body.symbols.map((symbol: string) => [symbol, { dates, closes: [50, 100, 110, 120] }])) });
    if (init.method === 'POST') return Response.json({ ok: true, channel: 'telegram', status: 'pending', token: 'tok', telegramUrl: 'https://t.me/lyra_bot?start=tok' });
    return Response.json({ ok: true, status: 'pending' });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const lookups = () => asked.filter(({ url }) => url === '/api/ticker-lookup').map(({ body }) => body.symbol);
const type = (value: string) => fireEvent.change(screen.getByLabelText('Tickers'), { target: { value } });
const rowOf = (symbol: string) => within(screen.getByRole('region', { name: 'Names you typed' })).getByText(symbol).closest('li') as HTMLElement;

function toHoldings() {
  render(<SubscribeForm telegram email live />);
  press('Get the briefing');
}

describe('the opening', () => {
  it('shows a sample of the read, called a sample, with the three promises', () => {
    render(<SubscribeForm telegram email live />);
    const sample = screen.getByRole('region', { name: /^Tonight's read/ });
    // A real company at a made-up price, so the card carries the tag and not a small grey word.
    expect(within(sample).getByText('Sample')).toBeTruthy();
    expect([...within(sample).getByRole('list', { name: 'Moves by group, a sample' }).children].map((row) => row.textContent)).toEqual(['Chips+3.4%', 'Payments+1.1%', 'Software-0.9%', 'Cloud-4.3%']);
    expect(within(sample).getByText('Yours, so it comes first')).toBeTruthy();
    expect([...screen.getByRole('list', { name: 'What to expect' }).children].map((tag) => tag.textContent)).toEqual(['Source-checked', 'Your holdings first', 'Easy to leave']);
  });

  it('before the briefing starts asks for an email alone, and still offers the topics and Telegram', () => {
    render(<SubscribeForm telegram email live={false} />);
    expect(screen.queryByText("Tonight's read")).toBeNull();
    expect(document.getElementById('subscribe-note')!.textContent).toContain('Research, not advice - Lyra never recommends.');
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy');
    press('Choose topics and delivery');
    expect(screen.getByRole('heading', { name: 'What do you hold?' })).toBeTruthy();
    press('Back');
    expect(screen.getByText('The briefing has not started yet')).toBeTruthy();
  });
});

describe('names typed on the first question', () => {
  it('become rows with the company, the price, the move with its day and a month as a line', async () => {
    toHoldings();
    type('nvda, cba');
    expect(lookups()).toEqual([]);
    await later(700);
    await later(50);
    expect(lookups()).toEqual(['NVDA', 'CBA']);
    expect(rowOf('NVDA').textContent).toContain('NVIDIA');
    expect(rowOf('NVDA').textContent).toContain('US$182.40');
    expect(rowOf('NVDA').textContent).toMatch(/\+1\.8% on \w+/);
    // A bare Australian ticker says which listing its price is from.
    expect(rowOf('CBA.AX').textContent).toContain('A$150.00');
    expect(rowOf('NVDA').querySelector('[data-line="up"]')).toBeTruthy();
    // The first close is from October: outside the month, so it is not in the line or its days.
    expect(screen.getByText(/^Lines show 24 Nov to Wed 23 Dec/).textContent).toContain('+20%');
    expect(screen.getByText('Prices: Yahoo Finance')).toBeTruthy();
  });

  it('name the close under the card when a price has no move to say its day, and every source a price is from', async () => {
    const credit = () => within(screen.getByRole('region', { name: 'Names you typed' })).getByText(/^Prices: /).textContent;
    quotes.NVDA = { ...QUOTES.NVDA!, changePercent: null };
    toHoldings();
    type('NVDA');
    await later(700);
    await later(50);
    expect(rowOf('NVDA').textContent).toContain('US$182.40');
    expect(rowOf('NVDA').textContent).not.toContain('%');
    expect(credit()).toBe("Prices: Yahoo Finance, Wednesday's close");
    // An Australian close can come from another source, which is named too.
    quotes.CBA = { ...QUOTES.CBA!, source: 'EODHD' };
    type('NVDA, CBA');
    await later(700);
    await later(50);
    expect(credit()).toBe("Prices: Yahoo Finance and EODHD, Wednesday's close");
  });

  it('are looked up once the typing rests, each once, with the ticker alone', async () => {
    toHoldings();
    type('N');
    await later(300);
    type('NVDA');
    await later(700);
    type('NVDA, CBA');
    await later(700);
    expect(lookups()).toEqual(['NVDA', 'CBA']);
    for (const { body, init } of asked) {
      expect(Object.keys(body).every((name) => ['symbol', 'symbols', 'range'].includes(name))).toBe(true);
      expect(init.credentials).toBe('omit');
    }
  });

  it('say so when there is no listing or no price, and a price that failed is asked for again', async () => {
    quotes.NVDA = 'failed';
    toHoldings();
    type('NVDA ZZZZ');
    await later(700);
    await later(50);
    expect(rowOf('ZZZZ').textContent).toContain('No listing found, so check the letters');
    expect(rowOf('NVDA').textContent).toContain('No price right now');
    // With no price on the card, there is no source to name.
    expect(screen.queryByText('Prices: Yahoo Finance')).toBeNull();
    quotes.NVDA = QUOTES.NVDA!;
    type('NVDA');
    await later(700);
    await later(50);
    expect(rowOf('NVDA').textContent).toContain('US$182.40');
  });

  it('are sent as typed, priced or not', async () => {
    toHoldings();
    type('cba, zzzz');
    await later(700);
    await later(50);
    press('Continue');
    press('Continue');
    expect(document.getElementById('subscribe-note')!.textContent).toContain('Research, not advice - Lyra never recommends.');
    press('Continue to Telegram');
    await later(50);
    expect(asked.find(({ url }) => url === '/api/subscribe')?.body.holdings).toEqual(['CBA', 'ZZZZ']);
  });
});

describe('after Telegram is opened', () => {
  it('the page waits, keeps the link, and asks for the tap again once it stops listening', async () => {
    toHoldings();
    press('Skip');
    press('Continue');
    press('Continue to Telegram');
    await later(50);
    const link = screen.getByRole('link', { name: 'Open Telegram' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(screen.getByText('Waiting for Telegram')).toBeTruthy();
    expect(screen.getByText('This page moves on when you press Start.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Telegram again' })).toBe(link);
    await later(15 * 60_000 + 6_000);
    expect(screen.getByText('One tap left')).toBeTruthy();
    const heard = asked.length;
    await later(30_000);
    expect(asked.length).toBe(heard);
  });
});

describe('the first week', () => {
  it.each([
    ['a Thursday afternoon in Sydney', '2026-12-24T04:00:00Z', ['Thu', 'Fri', 'Sat', 'Tue', 'Wed']],
    ['the same day after 8pm', '2026-12-24T09:30:00Z', ['Fri', 'Sat', 'Tue', 'Wed', 'Thu']],
    ['a Sunday', '2026-12-27T02:00:00Z', ['Tue', 'Wed', 'Thu', 'Fri', 'Sat']],
    ['Monday in New York, already Tuesday in Sydney', '2026-12-28T20:00:00Z', ['Tue', 'Wed', 'Thu', 'Fri', 'Sat']],
  ])('starts on the next evening it is sent: %s', (_when, now, evenings) => {
    expect(nextBriefingEvenings(new Date(now))).toEqual(evenings);
  });

  it('is five marks on a line, the first one filled', () => {
    const { container } = render(<FirstWeek now={new Date('2026-12-27T02:00:00Z')} />);
    expect([...container.querySelectorAll('[data-evening]')].map((mark) => mark.getAttribute('data-evening'))).toEqual(['first', 'later', 'later', 'later', 'later']);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('First on Tue, then Wed, Thu, Fri, Sat, around 8pm Sydney, Tuesday to Saturday');
    expect(screen.getByText('Tue 8pm')).toBeTruthy();
  });
});
