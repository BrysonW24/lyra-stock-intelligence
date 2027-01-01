/** @vitest-environment jsdom */
/**
 * v4-02, what was still slow: a visitor's sample is read beside Home's other reads, not after them all.
 * On the live build (1 Jan 2027) it was read last, and added 0.6 to 0.8 seconds to the wait before the first card.
 * The real page with only its reads stubbed, as home-first-card-wait.test.tsx does it.
 */
import { isValidElement, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';

/** What each case steers: who is reading, what the sample gives, and when the news answers. */
const reads = vi.hoisted(() => ({
  visitor: false,
  asked: [] as string[],
  book: (): Promise<unknown> => Promise.resolve(null),
  names: (): Promise<unknown> => Promise.resolve(null),
  news: (): Promise<unknown> => Promise.resolve(null),
}));

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({ ...demoDashboardData, mode: 'supabase', ...(reads.visitor ? { lookAround: true } : {}) }),
  getSampleBook: async () => { reads.asked.push('book'); return reads.book(); },
  getSampleWatchlist: async () => { reads.asked.push('names'); return reads.names(); },
}));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => ({ state: 'none' }) }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null }));
vi.mock('@/lib/market-context-live', () => ({
  getMarketContextLive: async () => ({ source: 'unavailable', regime: 'neutral' }),
  getMacroContextLive: () => new Promise(() => {}),
  getFxRatesLive: async () => null,
}));
vi.mock('@/lib/setup-status', () => ({ getSetupStatus: async () => ({ signedIn: !reads.visitor, alerts: null }) }));
vi.mock('@/lib/trading/paper-account-repo', () => ({ getPaperAccountSummaryAuthAware: async () => null }));
vi.mock('@/lib/twin/repo', () => ({ loadTwinAffinity: async () => null }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => null }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: () => reads.news() }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => (reads.visitor ? null : { id: 'reader' }), createSupabaseServiceClient: () => ({}) }));
vi.mock('@/lib/home-account', () => ({ getHomeAccount: async () => ({ telegramConnected: false, telegramSummary: null, alerts: null }) }));
vi.mock('@/lib/investor-filings', () => ({ getStoredFundMoves: async () => [] }));
vi.mock('@/lib/goal-colour-read', () => ({ readGoalColour: async () => null }));

const said = vi.spyOn(console, 'info').mockImplementation(() => {});

/** A made-up company, not a real one: one row of the sample as getSampleBook gives it, priced and with no stored row behind it. */
const SAMPLE_BOOK = [{
  id: null, symbol: 'HLFX', quantity: 8, averagePrice: 100, currentPrice: 120, marketValue: 960, unrealisedPnl: 160,
  unrealisedPnlPercent: 20, portfolioWeight: 100, signalScore: 50, scoreDelta: 0, signalStatus: 'no_signal',
  actionState: 'hold', suggestedAction: 'Hold', rsi: 50, macdState: 'flat', riskState: 'neutral', currency: 'USD',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] },
}];
/** Another made-up company, for the sample watchlist: a name with a price and no level of anyone's. Home hands the row on and reads nothing in it. */
const SAMPLE_NAMES = [{ symbol: 'QRTZ', companyName: 'Quartz Lane (made up)', category: 'Sample', targetBuyZone: null, currentPrice: 40 }];

/**
 * The page is loaded once, before any case. Loading it takes seconds the first time, and a case that times what Home
 * asks for must not count that: the first case used to give up while the page was still loading.
 */
let Home: (props: object) => Promise<ReactNode>;
beforeAll(async () => {
  // The same settings each case has, so the page loads as it would inside one.
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  Home = ((await import('@/app/page')) as unknown as { default: typeof Home }).default;
});
const home = (): Promise<ReactNode> => Home({ searchParams: Promise.resolve({}) });

/** Every element Home hands on, however deep in its props. */
function everyElement(root: unknown): { type: unknown; props: Record<string, unknown> }[] {
  const seen = new Set<unknown>();
  const found: { type: unknown; props: Record<string, unknown> }[] = [];
  const all: unknown[] = [root];
  for (const node of all) {
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    if (isValidElement(node)) found.push({ type: node.type, props: node.props as Record<string, unknown> });
    all.push(...Object.values(isValidElement(node) ? (node.props as object) : node));
  }
  return found;
}

const waitLines = () => said.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>).filter((line) => line.at === 'home');
const readNames = (line: Record<string, unknown> | undefined) => ((line?.reads ?? []) as [string, number][]).map(([name]) => name);
const handsOn = (page: ReactNode, sample: unknown) => everyElement(page).some(({ props }) => props.sample === sample);

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  reads.visitor = false;
  reads.asked.length = 0;
  reads.book = () => Promise.resolve(null);
  reads.names = () => Promise.resolve(null);
  reads.news = () => Promise.resolve(null);
  said.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a visitor\'s sample on Home', () => {
  it('is read while Home\'s other reads are still unanswered, not after them all', async () => {
    reads.visitor = true;
    reads.book = () => Promise.resolve(SAMPLE_BOOK);
    reads.names = () => Promise.resolve(SAMPLE_NAMES);
    // The news does not answer until it is told to. Before this mend the sample was not asked for until it had.
    let answerNews = (_: null) => {};
    reads.news = () => new Promise<null>((answer) => { answerNews = answer; });
    const drawn = home();
    try {
      await vi.waitFor(() => expect([...reads.asked].sort()).toEqual(['book', 'names']), { timeout: 3_000 });
      // Home is still waiting on the news, so it has not said its wait yet.
      expect(waitLines()).toHaveLength(0);
    } finally {
      // Whatever happened above, this Home is finished here, so it says nothing during the next case.
      answerNews(null);
      await drawn.catch(() => null);
    }
    const page = await drawn;
    // The sample reaches the page as it was read: the portfolio to its card, the names to theirs.
    expect(handsOn(page, SAMPLE_BOOK)).toBe(true);
    expect(handsOn(page, SAMPLE_NAMES)).toBe(true);
    const lines = waitLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'wait', reader: 'look around' });
    // It is still timed, under the same fixed name.
    expect(readNames(lines[0])).toContain('sample');
    expect(readNames(lines[0]).filter((name) => name === 'sample')).toHaveLength(1);
  });

  it('is not asked for, or timed, for a reader with an account', async () => {
    reads.book = () => Promise.resolve(SAMPLE_BOOK);
    reads.names = () => Promise.resolve(SAMPLE_NAMES);
    const page = await home();
    expect(reads.asked).toEqual([]);
    expect(handsOn(page, SAMPLE_BOOK)).toBe(false);
    expect(handsOn(page, SAMPLE_NAMES)).toBe(false);
    const lines = waitLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ reader: 'account' });
    expect(readNames(lines[0])).not.toContain('sample');
  });

  it('still draws Home when the sample cannot be read', async () => {
    reads.visitor = true;
    reads.book = () => Promise.reject(new Error('no answer'));
    reads.names = () => Promise.reject(new Error('no answer'));
    const page = await home();
    expect([...reads.asked].sort()).toEqual(['book', 'names']);
    expect(everyElement(page).length).toBeGreaterThan(0);
    expect(everyElement(page).some(({ props }) => Array.isArray(props.sample))).toBe(false);
    expect(waitLines()[0]).toMatchObject({ reader: 'look around' });
  });
});
