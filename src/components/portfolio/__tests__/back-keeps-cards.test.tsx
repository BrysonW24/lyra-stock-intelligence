// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on Portfolio's cards and Home's chart. Each card's own choice (what the chart
 * draws, its period, "Show all") stays with the page's entry in the browser's history: Back from a holding's page finds
 * the card as it was left, and a link to the page starts as the page opens. Here "Back" is the card mounted again on
 * the same entry, and "a link" is a new entry, as in back-keeps-choice.test.tsx.
 */
import type { ReactElement, ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgainstIndexCard } from '@/components/portfolio/AgainstIndexCard';
import { CompanyHealthCard } from '@/components/portfolio/CompanyHealthCard';
import { FallCards } from '@/components/portfolio/FallCards';
import { HoldingTilesCard } from '@/components/portfolio/HoldingTilesCard';
import { OnYourLine } from '@/components/portfolio/OnYourLine';
import { PortfolioAgainstIndex } from '@/components/simple/PortfolioAgainstIndex';
import type { LineEvent } from '@/lib/line-marks';
import { requestHoldingActions } from '@/lib/request-holding-actions';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import type { PortfolioHolding } from '@/types/scanner';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(), forgetPortfolioFrame: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn() }));
vi.mock('@/lib/request-holding-actions', async (original) => ({
  ...(await original<typeof import('@/lib/request-holding-actions')>()),
  requestHoldingActions: vi.fn(),
}));

const DAYS = ['2026-01-02', '2026-01-05', '2026-06-01', '2026-11-27', '2026-12-02', '2026-12-03', '2026-12-04'];
const on = (closes: number[]) => ({ dates: DAYS, closes });
const held = (patch: Partial<PortfolioHolding>): PortfolioHolding =>
  ({ symbol: 'TSTA', quantity: 10, averagePrice: 100, currentPrice: 150, marketValue: 1500, currency: 'USD', purchaseDate: '2026-01-05', ...patch }) as PortfolioHolding;
const MANY = Array.from({ length: 8 }, (_, i) => held({ symbol: `TST${i}`, marketValue: 1000 - i }));
const closes = vi.mocked(requestHoldingCloses);

beforeEach(() => {
  vi.mocked(requestPortfolioFrame).mockResolvedValue({ audPerUsd: 1.5, rateSession: '2026-12-04', indices: { USD: on([98, 100, 110, 117, 118, 119, 120]), AUD: null } });
  closes.mockResolvedValue(Object.fromEntries(['TSTA', ...MANY.map(({ symbol }) => symbol)].map((symbol) => [symbol, on([95, 100, 130, 144, 146, 148, 150])])));
  vi.mocked(requestHoldingActions).mockResolvedValue(null);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, limitPct: null, health: {} }) })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
/** A link to the page: a new entry, with only what Next puts there. */
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
/** Leaves the page and comes Back to the same entry. */
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
const chosen = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('Portfolio\'s first card', () => {
  const card = <AgainstIndexCard holdings={[held({})]} />;

  it('is on the view and the period left, on Back', async () => {
    render(card);
    await screen.findByText('+30.0 points');
    expect([chosen('You'), chosen('Since bought')]).toEqual([true, true]);
    fireEvent.click(screen.getByRole('radio', { name: 'By holding' }));
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(kept()).toEqual({ 'index.view': 'holdings', 'index.period': '1Y' });

    leaveAndComeBack(card);
    expect([chosen('By holding'), chosen('1Y')]).toEqual([true, true]);
  });

  it('opens as it always did when a link is followed to the page', () => {
    render(card);
    fireEvent.click(screen.getByRole('radio', { name: 'By holding' }));
    cleanup();
    followALink();
    render(card);
    expect([chosen('You'), chosen('Since bought')]).toEqual([true, true]);
  });

  it('leaves the period to a page that gives it one, and keeps only its own view', () => {
    const onPeriod = vi.fn();
    render(<AgainstIndexCard holdings={[held({})]} period="1M" onPeriod={onPeriod} />);
    fireEvent.click(screen.getByRole('radio', { name: '1W' }));
    fireEvent.click(screen.getByRole('radio', { name: 'By holding' }));
    expect(onPeriod).toHaveBeenCalledWith('1W');
    expect(kept()).toEqual({ 'index.view': 'holdings' });
  });

  it('keeps nothing for the picture alone, which has no switch', () => {
    window.history.replaceState({ lyraKept: { 'index.view': 'holdings' } }, '', window.location.href);
    render(<AgainstIndexCard holdings={[held({})]} plain />);
    expect(screen.queryByRole('radio')).toBeNull();
    // A kept view is not read either: the picture is the one line, as setup draws it.
    expect(screen.getByRole('region', { name: 'Your holdings against the S&P 500' })).toBeTruthy();
  });
});

describe('"Show all", on Back', () => {
  it('keeps every small chart shown', async () => {
    const tiles = async () => within(await screen.findByRole('list', { name: 'A small chart for each holding' })).getAllByRole('listitem');
    const card = <HoldingTilesCard holdings={MANY} span="Bought" moveOf={() => 0.8} whenOf={() => 'today'} pricedOn={() => ({ day: '2026-12-01', open: false })} companyOf={() => undefined} />;
    render(card);
    expect(await tiles()).toHaveLength(6);
    press('Show all 8 small charts');
    leaveAndComeBack(card);
    expect(await tiles()).toHaveLength(8);
    // And six again for a reader who follows a link to the page.
    cleanup();
    followALink();
    render(card);
    expect(await tiles()).toHaveLength(6);
  });

  it('keeps the whole of On your line shown', () => {
    const events: LineEvent[] = Array.from({ length: 7 }, (_, i) => ({ kind: 'buy', symbol: `TST${i}`, day: `2026-01-0${i + 1}`, title: `Bought TST${i}`, second: 'Example' }) as LineEvent);
    const list = <OnYourLine read={{ events, pins: [], notes: [], unread: [], doubted: [] }} />;
    const rows = () => within(screen.getByRole('region', { name: 'On your line' })).getAllByRole('listitem');
    render(list);
    expect(rows()).toHaveLength(5);
    press('Show all 7 on your line');
    leaveAndComeBack(list);
    expect(rows()).toHaveLength(7);
    press('Show fewer on your line');
    leaveAndComeBack(list);
    expect(rows()).toHaveLength(5);
  });

  it('keeps every company\'s health shown', () => {
    const card = <CompanyHealthCard hrefOf={(symbol) => `/tickers/${symbol}`} holdings={['A', 'B', 'C', 'D', 'E', 'F'].map((symbol) => ({ symbol }))} />;
    const rows = () => within(screen.getByRole('region', { name: 'Company health' })).getAllByRole('listitem');
    render(card);
    expect(rows()).toHaveLength(5);
    press('Show all 6');
    leaveAndComeBack(card);
    expect(rows()).toHaveLength(6);
  });
});

describe('How far below your peak, on Back', () => {
  const LAST = Date.parse(new Date().toISOString().slice(0, 10));
  const DATES = Array.from({ length: 300 }, (_, at) => new Date(LAST - (299 - at) * 86_400_000).toISOString().slice(0, 10));
  const line = { dates: DATES, closes: DATES.map((_, at) => (at === 150 ? 89 : at > 280 ? 98 : 100)), lastDayFinished: true };
  const NAMES = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'];
  const cards = (
    <FallCards
      holdings={NAMES.map((symbol) => held({ symbol, currentPrice: 100, marketValue: 1000, purchaseDate: DATES[0] }))}
      account
      currency="USD"
      nowOf={() => ({ price: 'US$100.00', move: null })}
      onOpen={vi.fn()}
    />
  );
  const names = async () => within(await screen.findByRole('list', { name: 'Your names' })).getAllByRole('button');

  it('is on the period left, with every name still shown', async () => {
    closes.mockResolvedValue(Object.fromEntries(NAMES.map((symbol) => [symbol, line])));
    render(cards);
    expect(await names()).toHaveLength(6);
    expect(chosen('1Y')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '6M' }));
    press('Show all 8');
    expect(kept()).toEqual({ 'fall.period': '6M', 'fall.all': true });

    leaveAndComeBack(cards);
    expect(await names()).toHaveLength(8);
    expect(chosen('6M')).toBe(true);
  });
});

describe('Home\'s chart, on Back', () => {
  const card = (
    <PortfolioAgainstIndex
      account
      holdings={[held({})]}
      head={{ label: 'Your portfolio today', value: '+0.7%', tone: 'up', line: { figure: '+A$600', tone: 'up', words: '· S&P 500 +0.3%' } }}
      total={{ value: 'A$86,400', second: 'In 1 holding' }}
    />
  );

  it('is on the period left, and on a month for a reader who follows a link', () => {
    render(card);
    expect(chosen('1M')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(kept()).toEqual({ 'home.period': '1Y' });

    leaveAndComeBack(card);
    expect(chosen('1Y')).toBe(true);

    cleanup();
    followALink();
    render(card);
    expect(chosen('1M')).toBe(true);
  });

  it('ignores a kept period the chart does not offer', () => {
    window.history.replaceState({ lyraKept: { 'home.period': '5Y' } }, '', window.location.href);
    render(card);
    expect(chosen('1M')).toBe(true);
  });
});
