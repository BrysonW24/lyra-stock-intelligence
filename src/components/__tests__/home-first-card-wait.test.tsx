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

import { MACRO_TAPE_READING, MACRO_TAPE_UNREAD, MacroTapeLoader, MacroTapePending } from '@/components/MacroTape';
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
    // While it is read it is the tape itself: its name, the two figures' names and no figure, with a line under it.
    const waiting = render(<MacroTapePending />).container;
    const tape = waiting.querySelector('[data-tape="Australia"]');
    expect(tape?.textContent).toContain('Cash rate');
    expect(tape?.textContent).toContain('AUD/USD');
    expect(tape?.textContent).not.toMatch(/\d/);
    expect([...waiting.querySelectorAll('[data-tape-read]')].map((line) => line.textContent)).toEqual([MACRO_TAPE_READING]);
    expect(MACRO_TAPE_READING).toMatch(/^Reading the cash rate and the dollar/);
    cleanup();
    const read = await getMacroContext('AU');
    macro.read = async () => read;
    const { container } = render(await MacroTapeLoader());
    expect(container.textContent).toContain('Cash rate');
    expect(container.textContent).toContain('AUD/USD');
  });

  it('stands in the tape\'s own parts, so nothing under it moves when the tape lands', async () => {
    const parts = (container: HTMLElement) => ({ tapes: container.querySelectorAll('[data-tape="Australia"]').length, lines: container.querySelectorAll('[data-tape-read]').length, box: container.querySelector('[data-tape="Australia"]')?.className });
    const waiting = parts(render(<MacroTapePending />).container);
    cleanup();
    // A figure that was read says where it came from on the line under the tape. The sample's figures say nothing there.
    const sample = await getMacroContext('AU');
    macro.read = async () => ({ ...sample, isDemo: false, indicators: sample.indicators.map((one) => (one.label === 'Cash rate' ? { ...one, source: 'RBA', period: 'Nov 2026' } : one)) });
    const landed = parts(render(await MacroTapeLoader()).container);
    // One tape and one line under it, before and after, and the tape's box is drawn the same way.
    expect(waiting).toEqual({ tapes: 1, lines: 1, box: landed.box });
    expect(landed).toEqual({ tapes: 1, lines: 1, box: waiting.box });
    // The line under the tape is about as long as the line of sources it stands for, so it takes as many lines.
    // A much shorter one takes fewer, and everything under the tape moves down when the sources arrive.
    expect(MACRO_TAPE_READING.length).toBeGreaterThanOrEqual(75);
    expect(MACRO_TAPE_READING.length).toBeLessThanOrEqual(90);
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
