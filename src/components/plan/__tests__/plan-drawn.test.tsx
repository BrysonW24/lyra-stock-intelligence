// @vitest-environment jsdom
/** Plan a trade as desk-plan-b-v3.html draws it: the list led by price, move and 30-day line, then the next step. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlanLoading from '@/app/plan/loading';
import { TradePlanCard, type PlanSymbolContext } from '@/components/plan/TradePlanCard';
import { lineRangeWords, oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { takeHandOver } from '@/lib/hand-over';
import type { ScanLines } from '@/lib/watch-lines';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => false, createSupabaseBrowserClient: () => null }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/plan' }));

beforeEach(() => {
  installMemoryStorage();
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// Made-up companies and prices.
const day = { priceDay: '2026-12-23', priceFinal: true, lastUpdated: '2026-12-23T22:00:00Z' };
const names: PlanSymbolContext[] = [
  { symbol: 'KESTR', name: 'Kestrel Tools', close: 182.4, move: 1.2, status: 'strong_setup', outcome: null, ...day },
  { symbol: 'MARLO', name: 'Marlow Freight', close: 174.85, move: -0.4, status: 'watchlist_setup', outcome: null, ...day },
  { symbol: 'PLAIN', name: 'Plain Paper', close: 50, status: 'watchlist_setup', outcome: null, ...day },
  { symbol: 'STILL', name: 'Still Water', close: 20, move: -0.04, status: 'watchlist_setup', outcome: null, ...day },
];
const closes: ScanLines = {
  KESTR: { closes: [100, 104, null, 110], to: '2026-12-23' },
  MARLO: { closes: [50, 49, 48], to: '2026-12-23' },
};
const card = (props: Partial<Parameters<typeof TradePlanCard>[0]> = {}) =>
  render(<TradePlanCard symbols={names} defaultAccountSize={20000} baseCurrency="USD" defaultMaxPositionPct={10} hasCapitalOnFile heldValue={0} heldByName={{}} heldNames={[]} {...props} />);
const row = (symbol: string) => screen.getByRole('button', { name: new RegExp(`^${symbol}`) });
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('the list', () => {
  it("leads each of the reader's names with its price and the day's move, and names no sector", () => {
    card({ mine: ['KESTR', 'MARLO', 'PLAIN', 'STILL'] });
    const yours = within(screen.getByRole('region', { name: 'Your names' }));
    expect(yours.getByRole('heading', { name: 'Your names' })).toBeTruthy();
    expect(yours.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'KESTRKestrel ToolsUS$182.40+1.2%',
      'MARLOMarlow FreightUS$174.85-0.4%',
      // No move was read, so none is shown: never a nought.
      'PLAINPlain PaperUS$50.00',
      'STILLStill WaterUS$20.000.0%',
    ]);
    const look = (symbol: string) => row(symbol).querySelector('[data-day-move]')?.className;
    expect(look('KESTR')).toContain('text-positive');
    expect(look('MARLO')).toContain('text-negative-soft');
    expect(look('STILL')).toContain('text-ink-2');
    expect(row('PLAIN').querySelector('[data-day-move]')).toBeNull();
  });

  it('opens without the 30-day lines, keeps their room, and draws them on one scale once they arrive', async () => {
    let arrive = (_: ScanLines) => {};
    card({ mine: ['KESTR', 'MARLO', 'PLAIN'], lines: new Promise<ScanLines>((resolve) => { arrive = resolve; }) });
    const rooms = () => Array.from(document.querySelectorAll('[data-line-room]'), (room) => room.querySelectorAll('svg').length);
    expect(rooms()).toEqual([0, 0, 0]);
    expect(document.querySelector('[data-lines-span]')?.getAttribute('aria-hidden')).toBe('true');
    arrive(closes);
    const scale = oneScale([percentFromStart(closes.KESTR!.closes), percentFromStart(closes.MARLO!.closes)])!;
    expect(await screen.findByText(`Lines show 30 days, ${lineRangeWords(scale)}`)).toBeTruthy();
    // A name whose prices could not be read has no line, and its row stands without one.
    expect(rooms()).toEqual([1, 1, 0]);
    // Under 360px the lines go, and so do the words about them.
    for (const part of document.querySelectorAll('[data-line-room], [data-lines-span]')) expect(part.className).toContain('max-[359px]:hidden');
  });

  it('says which close its prices are from, and that Lyra never places a trade', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T03:00:00Z') });
    card({ mine: ['KESTR'] });
    expect(screen.getByText(/^Prices: Yahoo Finance/).textContent).toContain("Prices: Yahoo Finance, Wednesday's close · Lyra never places a trade · Research");
  });

  it('with no names, says so, then why and what to do instead', () => {
    card({ symbols: [], emptyWhy: 'None has a score and a price yet, so type any ticker above.' });
    const empty = document.querySelector('[data-plan-empty]')!;
    expect(Array.from(empty.querySelectorAll('p'), (line) => line.textContent)).toEqual(['No names to list yet.', 'None has a score and a price yet, so type any ticker above.']);
    // No price is on the screen, so none is credited.
    expect(screen.getByText(/^Sums from your numbers/).textContent).toContain('Lyra never places a trade');
  });
});

describe('while it loads', () => {
  it("draws the reader's names as three grey outlines until this device is asked for them", () => {
    // What the server sends in Solo, before the names on the device are read.
    const html = new DOMParser().parseFromString(renderToStaticMarkup(
      <TradePlanCard symbols={names} defaultAccountSize={5000} baseCurrency={null} defaultMaxPositionPct={20} hasCapitalOnFile={false} soloMode />,
    ), 'text/html');
    const yours = html.querySelector('[aria-label="Your names"]')!;
    expect(yours.getAttribute('aria-busy')).toBe('true');
    expect(yours.querySelectorAll('[class*="h-[36px]"]')).toHaveLength(3);
    expect(html.querySelector('a[href="/plan?names=all"]')?.textContent).toContain('Other names Lyra scans');
    // It never lists the scan as if the reader had no names.
    expect(html.querySelector('[aria-label="Scanned names"]')).toBeNull();
    expect(html.body.textContent).not.toContain('KESTR');
  });

  it('says what the page is from the first moment', () => {
    render(<PlanLoading />);
    expect(screen.getByRole('heading', { level: 1, name: 'Plan a trade' })).toBeTruthy();
    expect(screen.getByText('Sizing from your own numbers')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Your names' }).getAttribute('aria-busy')).toBe('true');
  });
});

describe('a picked name', () => {
  it('marks the very same quote stale once another full session has passed', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T05:00:00Z') });
    card({ mine: ['KESTR'] });
    fireEvent.click(row('KESTR'));
    const pick = screen.getByRole('button', { name: 'Change ticker, currently KESTR' });
    expect(within(pick).getByText('stale')).toBeTruthy();
    expect(pick.textContent).toContain('US$182.40+1.2%');
  });

  it("shows its price and the day's move, and the header drops its line", () => {
    // The example belongs to the 23 December close. Pin this check to the same session as the list.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T03:00:00Z') });
    card({ mine: ['KESTR'] });
    expect(screen.getByText('Sizing from your own numbers')).toBeTruthy();
    fireEvent.click(row('KESTR'));
    expect(screen.getByRole('button', { name: 'Change ticker, currently KESTR' }).textContent).toBe('KESTRKestrel ToolsUS$182.40+1.2%');
    expect(screen.queryByText('Sizing from your own numbers')).toBeNull();
  });

  it('makes trying it with pretend money the main button, and logging a trade the quiet one', () => {
    card({ mine: ['KESTR'] });
    fireEvent.click(row('KESTR'));
    const tryIt = screen.getByRole('button', { name: 'Try it with pretend money' });
    const log = screen.getByRole('link', { name: 'Log a trade' });
    expect(tryIt.className).toContain('--lyra-brand-gradient');
    expect(log.className).not.toContain('--lyra-brand-gradient');
    expect(document.querySelectorAll('button[class*="--lyra-brand-gradient"]')).toHaveLength(1);
    expect(tryIt.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The log opens its form with this name filled in. The name is handed over, never put in the address.
    expect(log.getAttribute('href')).toBe('/trades');
    log.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(log);
    expect(takeHandOver('trade')).toBe('KESTR');
  });

  it('keeps "Copy these numbers" in More, a quiet button beside the figures it copies', () => {
    card({ mine: ['KESTR'] });
    fireEvent.click(row('KESTR'));
    const copy = screen.getByRole('button', { name: 'Copy these numbers' });
    expect(copy.closest('details')?.querySelector('summary')?.textContent).toContain('More');
    expect(copy.className).not.toContain('--lyra-brand-gradient');
  });

  it('draws the cost to buy and sell as one bar in its three parts', () => {
    card({ baseCurrency: 'AUD', symbols: [{ ...names[0]!, symbol: 'KESTR.AX', close: 40 }, names[1]!], mine: ['KESTR.AX'] });
    fireEvent.click(row('KESTR.AX'));
    type(/^Get out at/, '36');
    const parts = document.querySelector<HTMLElement>('[data-plan-cost-parts]')!;
    const keys = Array.from(within(parts).getByRole('list', { name: 'What the cost is made of' }).children, (key) => key.textContent);
    expect(keys[0]).toMatch(/^BrokerageA\$[\d.]+$/);
    expect(keys[1]).toBe('CurrencyA$0.00');
    expect(keys[2]).toMatch(/^Price slipA\$[\d.]+$/);
    // An Australian share in an Australian account changes no money, so that part has no length.
    expect(Array.from(parts.querySelectorAll<HTMLElement>('[data-part]'), (part) => part.dataset.part)).toEqual(['Brokerage', 'Price slip']);
    expect(within(parts).getByRole('img').getAttribute('aria-label')).toMatch(/^Cost to buy and sell A\$[\d.]+: brokerage A\$[\d.]+, currency A\$0\.00, price slip A\$[\d.]+$/);
  });

  it('offers no next step, and nothing to copy, where no share fits', () => {
    card({ defaultAccountSize: 1000 });
    fireEvent.click(row('KESTR'));
    expect(screen.getByText('No whole share fits.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try it with pretend money' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Log a trade' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy these numbers' })).toBeNull();
  });

  it('puts the prices, the size and the next step in one column on a laptop, and the pictures in the other', () => {
    card({ mine: ['KESTR'] });
    fireEvent.click(row('KESTR'));
    const pictures = document.querySelector('[data-plan-pictures]')!;
    expect(pictures.className).toContain('lg:col-start-2');
    expect(pictures.querySelector('[data-plan-line]')).toBeTruthy();
    expect(within(pictures as HTMLElement).getByText('Check this trade first')).toBeTruthy();
    for (const left of [screen.getByText('Example size'), screen.getByRole('button', { name: /^Your limits/ }), screen.getByRole('link', { name: 'Log a trade' })]) {
      expect(pictures.contains(left)).toBe(false);
      expect(left.closest('[class*="lg:col-start-1"]')).toBeTruthy();
    }
  });
});
