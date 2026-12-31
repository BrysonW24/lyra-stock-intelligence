/** @vitest-environment jsdom */
/**
 * v4-02: Home says how long its first card waited, and no longer waits on the Australia tape's read.
 * The real page with only its reads stubbed, as home-goal-plan.test.tsx does it.
 */
import { cleanup, render } from '@testing-library/react';
import { isValidElement, Suspense, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';

const macro = vi.hoisted(() => ({ read: (): Promise<unknown> => new Promise(() => {}) }));

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ ...demoDashboardData, mode: 'supabase' }), getSampleBook: async () => null, getSampleWatchlist: async () => null }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => ({ state: 'none' }) }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null }));
vi.mock('@/lib/market-context-live', () => ({
  getMarketContextLive: async () => ({ source: 'unavailable', regime: 'neutral' }),
  getMacroContextLive: () => macro.read(),
  getFxRatesLive: async () => null,
}));
vi.mock('@/lib/setup-status', () => ({ getSetupStatus: async () => ({ signedIn: true, alerts: null }) }));
vi.mock('@/lib/trading/paper-account-repo', () => ({ getPaperAccountSummaryAuthAware: async () => null }));
vi.mock('@/lib/twin/repo', () => ({ loadTwinAffinity: async () => null }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => null }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: async () => null }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => ({ id: 'reader' }), createSupabaseServiceClient: () => ({}) }));
vi.mock('@/lib/home-account', () => ({ getHomeAccount: async () => ({ telegramConnected: false, telegramSummary: null, alerts: null }) }));
vi.mock('@/lib/investor-filings', () => ({ getStoredFundMoves: async () => [] }));
vi.mock('@/lib/goal-colour-read', () => ({ readGoalColour: async () => null }));

import { MACRO_TAPE_UNREAD, MacroTapeLoader, MacroTapePending } from '@/components/MacroTape';
import { MacroContextStrip } from '@/components/MacroContextStrip';
import { homeWait } from '@/components/home-wait';
import { getMacroContext } from '@/lib/macro-context';

const said = vi.spyOn(console, 'info').mockImplementation(() => {});

async function home(): Promise<ReactNode> {
  const page = (await import('@/app/page')) as unknown as { default: (props: object) => Promise<ReactNode> };
  return page.default({ searchParams: Promise.resolve({}) });
}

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

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  macro.read = () => new Promise(() => {});
  said.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the wait before Home draws its first card', () => {
  it('times each read from the start, and gives every one, last to answer first', async () => {
    let clock = 1_000;
    const wait = homeWait(() => clock);
    const reads = [wait.read('fast', Promise.resolve('a')), wait.read('plain', 7)];
    let answerSlow = (_: string) => {};
    const slow = wait.read('slow', new Promise<string>((answer) => { answerSlow = answer; }));
    const failed = wait.read('failed', Promise.reject(new Error('no answer')));
    clock = 1_040;
    expect(await Promise.all(reads)).toEqual(['a', 7]);
    await expect(failed).rejects.toThrow('no answer');
    clock = 1_900;
    answerSlow('b');
    expect(await slow).toBe('b');
    clock = 2_000;
    const lines: string[] = [];
    const told = wait.done('account', (line) => lines.push(line));
    expect(told).toEqual({ reader: 'account', ms: 1_000, reads: [['slow', 900], ['fast', 40], ['plain', 40], ['failed', 40]] });
    expect(lines.map((line) => JSON.parse(line))).toEqual([{ at: 'home', event: 'wait', ...told }]);
  });

  it('is said once for a Home, with the kind of reader and nothing that names them', async () => {
    await home();
    const lines = waitLines();
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0]!).sort()).toEqual(['at', 'event', 'ms', 'reader', 'reads']);
    expect(lines[0]).toMatchObject({ event: 'wait', reader: 'account' });
    // Every read is in it by its fixed name, a read that starts late beside the one it waited for (reasons, lists).
    const names = (lines[0]!.reads as [string, number][]).map(([name]) => name);
    expect(names).toEqual(expect.arrayContaining(['lists', 'reasons', 'who', 'goal', 'money']));
    expect(names).not.toContain('macro');
    for (const name of names) expect(name).toMatch(/^[a-z ]+$/);
    for (const holding of demoDashboardData.portfolio) expect(JSON.stringify(lines[0])).not.toContain(holding.symbol);
  });
});

describe('the Australia tape on Home', () => {
  it('does not hold Home up: the page is ready while the tape is still being read', async () => {
    // The read never answers here. Before v4-02 this Home never drew.
    const page = await home();
    const tape = everyElement(page).find(({ type, props }) => type === Suspense && isValidElement(props.children) && props.children.type === MacroTapeLoader);
    expect(tape).toBeTruthy();
    expect(isValidElement(tape!.props.fallback) && tape!.props.fallback.type).toBe(MacroTapePending);
    // And nothing on Home is handed the strip with figures it had to wait for.
    expect(everyElement(page).some(({ type }) => type === MacroContextStrip)).toBe(false);
  });

  it('says it is reading, then draws the two figures', async () => {
    expect(render(<MacroTapePending />).container.textContent).toBe('AustraliaReading the cash rate and the dollar.');
    cleanup();
    const read = await getMacroContext('AU');
    macro.read = async () => read;
    const { container } = render(await MacroTapeLoader());
    expect(container.textContent).toContain('Cash rate');
    expect(container.textContent).toContain('AUD/USD');
  });

  it('says the figures are unavailable when the read fails, in the strip\'s own words', async () => {
    macro.read = async () => { throw new Error('no answer'); };
    const failed = render(await MacroTapeLoader()).container.textContent;
    cleanup();
    const empty = render(<MacroContextStrip data={{ ...(await getMacroContext('AU')), indicators: [] }} />).container.textContent;
    expect(failed).toBe(`Australia${MACRO_TAPE_UNREAD}`);
    expect(failed).toBe(empty);
  });
});
