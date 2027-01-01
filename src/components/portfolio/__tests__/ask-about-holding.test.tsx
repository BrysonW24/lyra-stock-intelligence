// @vitest-environment jsdom
/**
 * "Ask about this" on an opened holding and on Needs a look (v4-10): one tap to Ask from the holding in front of the
 * reader, with nothing to type. Each question is one Ask is given the answer to, and it is offered only for a
 * signed-in reader's own holding: a sample is nobody's, and a book kept on the device stays there.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AskAbout, AskAboutCard } from '@/components/chat/AskAbout';
import { askHolding, askNeedsALook } from '@/components/chat/card-questions';
import { NeedsALookCard } from '@/components/portfolio/NeedsALookCard';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { ListCard } from '@/components/ScreenKit';
import { lookCalendar } from '@/lib/portfolio-look';
import type { DashboardData, PortfolioHolding, SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const sent = vi.hoisted(() => vi.fn());
const at = vi.hoisted(() => ({ closes: null as unknown }));
vi.mock('@/lib/launcher-events', async (original) => ({ ...(await original<typeof import('@/lib/launcher-events')>()), openLauncher: sent }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => at.closes }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: async () => null }));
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

type Page = Parameters<typeof askHolding>[0];
const account: Page = { mode: 'supabase' };
const visitor: Page = { mode: 'supabase', lookAround: true };
const solo: Page = { mode: 'solo' };
const demo: Page = { mode: 'demo' };
const scan = [{ symbol: 'AAA' }, { symbol: 'BBB' }];

afterEach(() => {
  cleanup();
  sent.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the question about a holding', () => {
  it('asks what is happening with it, when the scan reads the name', () => {
    expect(askHolding(account, 'AAA', 'AAA', scan)).toEqual({ card: 'AAA', question: 'What is happening with AAA?', about: 'AAA' });
  });

  it('asks nothing of a name outside the scan: Ask has no row for it', () => {
    expect(askHolding(account, 'ZZZ', 'ZZZ', scan)).toBeNull();
    expect(askHolding(account, 'AAA', 'AAA', [])).toBeNull();
    // No new price while the rest of the scan has one: its row is from an older price, so nothing is asked of it.
    expect(askHolding(account, 'AAA', 'AAA', [{ symbol: 'AAA', late: true }])).toBeNull();
  });

  it('is only for a signed-in account: never a visitor, Solo or example data', () => {
    for (const page of [visitor, solo, demo]) expect(askHolding(page, 'AAA', 'AAA', scan)).toBeNull();
  });
});

describe('the question on Needs a look', () => {
  const size = { key: 'size:AAA:25:38', symbol: 'AAA' };
  const month = { key: 'month:BBB', symbol: 'BBB' };

  it("asks Home's own question about a holding past a limit the reader set, under this card's name", () => {
    expect(askNeedsALook(account, size, true, [])).toEqual({ card: 'Needs a look', question: 'How much of my portfolio is AAA, and what limit did I set?', about: 'AAA' });
  });

  it('asks what is happening with the first holding for every other row', () => {
    expect(askNeedsALook(account, month, true, scan)).toEqual({ card: 'Needs a look', question: 'What is happening with BBB?', about: 'BBB' });
    // The largest holding, said to a reader with no limit of their own: there is no limit to ask about.
    expect(askNeedsALook(account, size, false, scan)?.question).toBe('What is happening with AAA?');
  });

  it('asks nothing with no row, of a name outside the scan, or of holdings that are not an account\'s', () => {
    expect(askNeedsALook(account, undefined, true, scan)).toBeNull();
    expect(askNeedsALook(account, { key: 'month:ZZZ', symbol: 'ZZZ' }, true, scan)).toBeNull();
    for (const page of [visitor, solo, demo]) {
      expect(askNeedsALook(page, size, true, scan)).toBeNull();
      expect(askNeedsALook(page, month, true, scan)).toBeNull();
    }
  });
});

describe('the row as a card of its own', () => {
  it('draws one card that hands its question to Ask, and nothing with no question', () => {
    const ask = { card: 'AAA', question: 'What is happening with AAA?', about: 'AAA' };
    const { container, rerender } = render(<AskAboutCard ask={ask} />);
    const card = container.querySelector('[data-ask-card]')!;
    expect(card.textContent).toBe('Ask about thisWhat is happening with AAA?');
    fireEvent.click(within(card as HTMLElement).getByRole('button'));
    expect(sent).toHaveBeenCalledWith('chat', ask);
    rerender(<AskAboutCard ask={null} />);
    expect(container.innerHTML).toBe('');
  });
});

describe("a list card's Ask about this", () => {
  it('is the last thing in the card, under its note', () => {
    const { container } = render(
      <ListCard title="A card" foot={['A note.']} ask={<AskAbout ask={{ card: 'A card', question: 'A question?' }} />}>
        <li>A row</li>
      </ListCard>,
    );
    const card = container.querySelector('section')!;
    expect(card.textContent).toBe('A cardA rowA note.Ask about thisA question?');
    expect(card.lastElementChild?.hasAttribute('data-card-ask')).toBe(true);
  });

  it('holds no room when the card has no question', () => {
    const { container } = render(<ListCard title="A card"><li>A row</li></ListCard>);
    expect(container.querySelector('[data-card-ask]')).toBeNull();
  });
});

describe('Needs a look, with its question', () => {
  const DAYS = ['2026-11-20', '2026-11-23', '2026-12-08', '2026-12-23'];
  const month = (from: number, to: number) => ({ dates: DAYS, closes: [from, from, (from + to) / 2, to] });
  const held = (symbol: string) =>
    ({ id: `row-${symbol}`, symbol, quantity: 10, averagePrice: 100, currentPrice: 100, marketValue: 1000, unrealisedPnl: 0, unrealisedPnlPercent: 0, portfolioWeight: 20, currency: 'AUD', purchaseDate: '2024-03-01', riskState: 'neutral' }) as unknown as PortfolioHolding;
  const book = ['CBA.AX', 'BHP.AX', 'CSL.AX', 'WES.AX', 'NAB.AX'].map(held);
  const scanned = [{ symbol: 'BHP.AX' }] as SignalRow[];
  const props = (reader: Partial<ComponentProps<typeof NeedsALookCard>['reader']> = {}): ComponentProps<typeof NeedsALookCard> => ({
    holdings: book, onDevice: false, hrefOf: (row) => `/tickers/${row.symbol}`, onRest: () => {},
    calendar: lookCalendar({ events: [], source: 'live' }),
    reader: { place: 'account', mode: 'supabase', signals: scanned, maxPositionPct: 25, ...reader },
  });

  beforeEach(() => {
    installMemoryStorage();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T00:00:00Z') });
    at.closes = { ...Object.fromEntries(book.map((row) => [row.symbol, month(100, 100)])), 'BHP.AX': month(100, 92) };
  });

  it('ends with a question about the holding its first row names, and hands it to Ask', async () => {
    const { container } = render(<NeedsALookCard {...props()} />);
    expect(await screen.findByText('BHP.AX is down 8.0% over a month')).toBeTruthy();
    const row = container.querySelector('[data-card-ask]') as HTMLElement;
    expect(row.textContent).toBe('Ask about thisWhat is happening with BHP.AX?');
    expect(container.querySelector('section')!.lastElementChild).toBe(row);
    fireEvent.click(within(row).getByRole('button'));
    expect(sent).toHaveBeenCalledWith('chat', { card: 'Needs a look', question: 'What is happening with BHP.AX?', about: 'BHP.AX' });
  });

  it('has no question for a holding the scan does not read', async () => {
    const { container } = render(<NeedsALookCard {...props({ signals: [] })} />);
    expect(await screen.findByText('BHP.AX is down 8.0% over a month')).toBeTruthy();
    expect(container.querySelector('[data-card-ask]')).toBeNull();
  });

  it("has none for a visitor or on Solo: those holdings are kept on the device", async () => {
    for (const reader of [{ place: 'visitor' as const }, { place: 'solo' as const, mode: 'solo' as const }]) {
      const { container, unmount } = render(<NeedsALookCard {...props(reader)} onDevice />);
      expect(await screen.findByText('BHP.AX is down 8.0% over a month')).toBeTruthy();
      expect(container.querySelector('[data-card-ask]')).toBeNull();
      unmount();
    }
  });
});

describe('an opened holding, with its question', () => {
  const holding = {
    id: 'lot-nvda', symbol: 'NVDA', quantity: 20, averagePrice: 100, currentPrice: 120, marketValue: 2400, unrealisedPnl: 400,
    unrealisedPnlPercent: 20, portfolioWeight: 25, signalScore: 55, scoreDelta: -16, signalStatus: 'no_signal',
    actionState: 'hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD',
    explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
  };
  // AMD is held and outside the scan.
  const other = { ...holding, id: 'lot-amd', symbol: 'AMD', portfolioWeight: 75 };
  const data = (over: Record<string, unknown> = {}) => ({
    generatedFrom: 'supabase', mode: 'supabase', portfolio: [holding, other],
    signals: [{ symbol: 'NVDA', companyName: 'NVIDIA', priceChange1d: 2, sample: false }], latestRun: { timeframe: '1h' }, ...over,
  }) as unknown as DashboardData;
  const screenIs = (phone: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 639px)', addEventListener: () => {}, removeEventListener: () => {} }));

  beforeEach(() => {
    installMemoryStorage();
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(
      String(url) === '/api/trades' ? { ok: true, logs: [] } : String(url) === '/api/holdings/actions' ? { actions: {} } : { ok: true, account: false, owner: null, plans: [] },
    )));
    window.history.replaceState(null, '', '/portfolio');
  });
  const open = (symbol: string) => fireEvent.click(screen.getByRole('button', { name: `${symbol} details` }));

  it('on a phone, asks about it under the what-if and over the way to its own page', () => {
    screenIs(true);
    render(<PortfolioView data={data()} />);
    open('NVDA');
    const page = document.querySelector('[data-holding-page="NVDA"]') as HTMLElement;
    const card = page.querySelector('[data-ask-card]') as HTMLElement;
    expect(card.textContent).toBe('Ask about thisWhat is happening with NVDA?');
    const words = page.textContent!;
    const places = ['What if you sold some?', 'Ask about this', 'Open NVDA'].map((part) => words.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    fireEvent.click(within(card).getByRole('button'));
    expect(sent).toHaveBeenCalledWith('chat', { card: 'NVDA', question: 'What is happening with NVDA?', about: 'NVDA' });
  });

  it('on a phone, has no question for a holding the scan does not read', () => {
    screenIs(true);
    render(<PortfolioView data={data()} />);
    open('AMD');
    const page = document.querySelector('[data-holding-page="AMD"]') as HTMLElement;
    expect(page.textContent).toContain('What if you sold some?');
    expect(page.querySelector('[data-ask-card]')).toBeNull();
  });

  it('on a wider screen, asks the same inside the opened row', () => {
    screenIs(false);
    render(<PortfolioView data={data()} />);
    open('NVDA');
    const columns = document.querySelector('[data-holding-columns]') as HTMLElement;
    expect(columns.querySelector('[data-ask-card]')!.textContent).toBe('Ask about thisWhat is happening with NVDA?');
  });
});
