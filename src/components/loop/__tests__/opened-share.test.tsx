// @vitest-environment jsdom
/** Test an idea opened on one share from a link: what the address may name, and what the reader is shown. */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PracticeEvidence } from '@/lib/trading/practice-evidence';

const got = vi.hoisted(() => ({
  user: { id: 'reader' } as { id: string } | null,
  data: {} as Record<string, unknown>,
  todays: vi.fn(),
  evidence: vi.fn(),
  trades: vi.fn(),
  posts: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/track-record/ScoreLabel', () => ({ ScoreLabel: () => <p>Score not proven</p> }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => got.data }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => ({ state: 'none' }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: got.user } }) } }) }));
vi.mock('@/lib/loop/read-idea', () => ({ readTodaysIdea: got.todays }));
vi.mock('@/lib/trading/practice-evidence', () => ({ readPracticeEvidence: got.evidence }));
vi.mock('@/lib/trading/pretend-trades', async (real) => ({ ...(await real<object>()), readPretendTrades: got.trades }));
vi.mock('@/lib/trading/trade-splits-read', () => ({ readTradeSplits: vi.fn() }));

import TestAnIdeaPage from '@/app/test-an-idea/page';
import { openedSymbol, testAnIdeaHref } from '@/lib/loop/opened-share';

/** A Monday morning in Sydney, after Friday's close in New York. */
const NOW = new Date('2026-12-20T22:00:00Z');
const EVIDENCE: PracticeEvidence = {
  reasons: [{ fact: 'Volume 2.1 times its 20-day average', from: "Lyra's scan, Fri 18 Dec" }],
  scan: "Lyra's scan, Fri 18 Dec",
  count: { fact: '61 of 119 strong setups rose above costs in 20 trading days', from: 'Track Record, every past strong setup to Tue 24 Nov' },
  risk: { fact: 'Its biggest fall in the past year was 23%, July to October.', from: 'Yahoo' },
};
const row = (more: Record<string, unknown> = {}) => ({ symbol: 'NVDA', companyName: 'NVIDIA', status: 'strong_setup', score: 80, close: 118.4, priceChange1d: 1.8, priceDay: '2026-12-18', priceFinal: true, lastUpdated: '2026-12-18T20:30:00Z', ...more });

const open = async (symbol?: string | string[]) => render(await TestAnIdeaPage({ searchParams: Promise.resolve(symbol === undefined ? {} : { symbol }) }));
const card = () => document.querySelector('[data-loop-card="opened"]') as HTMLElement | null;
const words = (element: Element | null) => element?.textContent?.replace(/\u00a0/g, ' ') ?? '';
const tryIt = () => screen.queryByRole('button', { name: 'Try it with pretend money' });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.clearAllMocks();
  vi.stubGlobal('fetch', got.posts);
  got.user = { id: 'reader' };
  got.data = { mode: 'supabase', signals: [row()], portfolio: [], watchlist: [] };
  got.todays.mockResolvedValue({ state: 'none' });
  got.evidence.mockResolvedValue(EVIDENCE);
  got.trades.mockResolvedValue({ state: 'none' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the address', () => {
  it('names one share, and what it builds is what it reads', () => {
    for (const symbol of ['NVDA', 'CBA.AX', 'BRK.B', 'BF-B']) {
      const href = testAnIdeaHref(symbol);
      expect(href).toBe(`/test-an-idea?symbol=${symbol}`);
      expect(openedSymbol(Object.fromEntries(new URL(href, 'https://lyra.example').searchParams))).toBe(symbol);
    }
    expect(openedSymbol({ symbol: ' nvda ' })).toBe('NVDA');
  });

  it('is the plain page when it names no share Lyra could look up', () => {
    for (const symbol of [undefined, '', '../radar', '<b>', 'NVDA AMD', ['NVDA', 'AMD']]) expect(openedSymbol({ symbol })).toBeNull();
    expect(testAnIdeaHref('not a ticker')).toBe('/test-an-idea');
  });
});

describe('opened on one share', () => {
  it('shows its price, its evidence with sources, what could go wrong and the button, before the other cards', async () => {
    await open('NVDA');
    const share = words(card());
    for (const said of ['NVIDIA', 'US$118.40', '+1.8% on 18 Dec', 'Price: Yahoo Finance, 18 Dec close', EVIDENCE.reasons![0].fact, EVIDENCE.reasons![0].from, EVIDENCE.count!.fact, EVIDENCE.count!.from, 'What could go wrong', EVIDENCE.risk.fact, 'Score not proven']) expect(share).toContain(said);
    expect(tryIt()).not.toBeNull();
    expect([...document.querySelectorAll('[data-loop-card]')].map((each) => each.getAttribute('data-loop-card'))).toEqual(['opened', 'goal', 'trying', 'paid']);
    expect(share).not.toMatch(/\b(buy|sell) (it|now|this)\b/i);
  });

  it('places nothing and opens no sheet: both taps are still to come', async () => {
    await open('NVDA');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(got.posts).not.toHaveBeenCalled();
  });

  it('is there at a weekend and for a share they hold or watch, which today\'s idea never is', async () => {
    vi.setSystemTime(new Date('2026-12-19T22:00:00Z'));
    got.data = { ...got.data, portfolio: [{ symbol: 'NVDA' }], watchlist: [{ symbol: 'NVDA' }] };
    await open('NVDA');
    expect(words(card())).toContain(EVIDENCE.risk.fact);
    expect(tryIt()).not.toBeNull();
    expect(got.todays).not.toHaveBeenCalled();
  });

  it('says why a share can\'t be tried, with no button and a way on', async () => {
    for (const [signals, because] of [
      [[], 'Lyra has no scan of it'],
      [[row({ score: null })], 'it has no score'],
      [[row({ priceDay: '2026-12-10', lastUpdated: '2026-12-10T20:30:00Z' })], "Lyra's latest price for it is from 10 Dec"],
    ] as const) {
      got.data = { ...got.data, signals };
      await open('NVDA');
      expect(words(card())).toContain(`You can't try this one with pretend money yet, because ${because}.`);
      // It is a fact about the share, so it is in the share's own card and not loose between two.
      expect(card()!.querySelector('[data-cannot-try]')!.closest('section')!.textContent).toContain('NVDA');
      expect(tryIt()).toBeNull();
      expect(within(card()!).getByRole('link', { name: "See today's idea" }).getAttribute('href')).toBe('/test-an-idea');
      cleanup();
    }
  });

  it('says nothing about a share when the scan could not be read, and never that it has no scan', async () => {
    got.data = { ...got.data, signals: [], unavailable: true };
    await open('NVDA');
    expect(within(card()!).getByRole('alert').textContent).toContain('NVDA could not be read just now.');
    expect(within(card()!).getByRole('button', { name: 'Try again' })).toBeTruthy();
    // The goal beside it can't be worked out either, so nothing is said about the rest of the page.
    expect(words(card())).toContain("Lyra's scan did not load.");
    expect(words(card())).not.toContain('rest of this page');
    expect(words(card())).not.toContain('no scan');
    expect(tryIt()).toBeNull();
  });

  it('tells evidence that was not read from evidence with nothing in it', async () => {
    got.evidence.mockResolvedValue(null);
    await open('NVDA');
    expect(words(card())).toContain('Its evidence was not read');
    expect(words(card())).toContain('Lyra could not check what could go wrong.');
    cleanup();
    got.evidence.mockResolvedValue({ ...EVIDENCE, reasons: [], count: null });
    await open('NVDA');
    expect(words(card())).toContain('Nothing unusual in its volume, 60-day low or 50-day average');
    expect(words(card())).not.toContain('Score not proven');
    cleanup();
    got.evidence.mockResolvedValue({ ...EVIDENCE, reasons: null });
    await open('NVDA');
    expect(words(card())).toContain('Its daily prices were not read');
    expect(words(card())).toContain(EVIDENCE.risk.fact);
  });

  it('asks a visitor to sign in to test that share, and reads nothing for them', async () => {
    got.user = null;
    await open('CBA.AX');
    expect(screen.getByText('Sign in to test CBA with pretend money.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(got.evidence).not.toHaveBeenCalled();
    expect(got.trades).not.toHaveBeenCalled();
  });
});

describe('what must never show on it', () => {
  it('no button while they are trying it, and it says so', async () => {
    const steps = [5, 20, 60].map((days, i) => ({ days, state: 'due', dueOn: ['2026-12-24', '2027-01-15', '2027-03-16'][i] }));
    got.trades.mockResolvedValue({ state: 'ready', counts: { ahead: 0, behind: 0 }, trades: [{ id: 't', symbol: 'NVDA', countedFrom: '2026-12-17', sold: null, steps }] });
    await open('NVDA');
    expect(words(card())).toContain('You are trying it');
    expect(tryIt()).toBeNull();
    expect(words(card())).not.toContain(EVIDENCE.risk.fact);
  });

  it('a price with no day is left out, with no button', async () => {
    got.data = { ...got.data, signals: [row({ priceDay: null, lastUpdated: null })] };
    await open('NVDA');
    expect(words(card())).not.toContain('US$118.40');
    expect(words(card())).toContain("because Lyra can't tell which day its price is from");
    expect(tryIt()).toBeNull();
  });

  it('a day still trading is never called a close', async () => {
    got.data = { ...got.data, signals: [row({ priceFinal: false })] };
    await open('NVDA');
    expect(words(card())).toContain('Price: Yahoo Finance, 18 Dec');
    expect(words(card())).not.toContain('18 Dec close');
  });

  it('links to no stock page for a name with no scan', async () => {
    got.data = { ...got.data, signals: [] };
    await open('ZZZQ');
    expect([...card()!.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/test-an-idea']);
  });
});

it('opens as it always has with no share named', async () => {
  await open();
  expect(card()).toBeNull();
  expect(got.todays).toHaveBeenCalledOnce();
  expect(got.evidence).not.toHaveBeenCalled();
  expect([...document.querySelectorAll('[data-loop-card]')].map((each) => each.getAttribute('data-loop-card'))).toEqual(['goal', 'idea', 'trying', 'paid']);
});
