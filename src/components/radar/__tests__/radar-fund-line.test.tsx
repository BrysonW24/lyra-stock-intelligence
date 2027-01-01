// @vitest-environment jsdom
/**
 * v4-18: one line under Radar's count on how past Strong setups did against the index fund, opening Track Record.
 * It is the market test's own sentence, and it is drawn only once the test holds a settled result against the fund.
 * The companies are made up (TSTA, TSTB, TSTC).
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { PassMark, ScoreTest, ScoreVerdict, YardstickComparison } from '@/lib/score-test';
import type { DashboardData, SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const read = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('@/lib/data', async (original) => ({ ...(await original<typeof import('@/lib/data')>()), getDashboardData: async () => read.data }));
vi.mock('@/lib/market/scan-list', () => ({ readScanList: async () => null }));
vi.mock('@/lib/market/up-the-list-read', () => ({ readUpTheList: async () => null }));
vi.mock('@/lib/market/against-industry-read', () => ({ readIndustryMoves: async () => ({}) }));
vi.mock('@/lib/watch-lines', () => ({ readScanLines: async () => ({}) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import RadarPage from '@/app/radar/page';
import { RadarList } from '@/components/radar/RadarList';
import { cacheSet, resetCacheForTests } from '@/lib/cache';
import { VERDICT_SAY, fundLine } from '@/lib/score-verdict';
import { TRACK_RECORD_KEPT } from '@/lib/track-record';

const against = (verdict: ScoreVerdict, more: Partial<YardstickComparison> = {}): YardstickComparison => ({ n: 40, setupPct: 2, yardstickPct: 1, differencePct: 0.7, spells: 8, verdict, detectablePct: 1, enoughFrom: null, ...more });
/** The market test with Strong setups over 20 days set against the average scanned stock and the fund. */
const test = (passMark: PassMark, fund: ScoreVerdict | null, scan: ScoreVerdict = 'too_early', more: Partial<ScoreTest> = {}): ScoreTest => ({
  bands: [{ signalStatus: 'strong_setup', setups: 40, horizons: [{ horizon: '20d', scan: against(scan), index: fund ? against(fund) : null, rising: null, falling: null }] }],
  passMark,
  waitingOn: null,
  listBeatFund: false,
  ...more,
});
/** The same test with the fund's comparison given whole, for a comparison that is still waiting. */
const testWith = (passMark: PassMark, index: YardstickComparison, more: Partial<ScoreTest> = {}): ScoreTest => {
  const made = test(passMark, index.verdict, 'no_clear_difference', more);
  made.bands[0]!.horizons[0]!.index = index;
  return made;
};
/** No clear difference so far, but a gap worth having could not have shown yet: the mark is "too early". */
const STILL_WAITING = against('no_clear_difference', { spells: 7, spellsNeeded: 94, detectablePct: 3.7, enoughFrom: '2033-09-26' });

const BEHIND = 'So far Strong setups have done worse than a Nasdaq-100 fund.';
const NO_DIFFERENCE = 'So far there is no clear difference between Strong setups and a Nasdaq-100 fund.';

const row = (symbol: string, status: SignalRow['status'], extra: Partial<SignalRow> = {}): SignalRow => ({ ...demoDashboardData.signals[0]!, symbol, companyName: `${symbol} Inc`, status, sample: false, scoredOn: 'daily', lastUpdated: '2026-12-30T22:05:00Z', ...extra });
const SIGNALS = [row('TSTA', 'strong_setup'), row('TSTB', 'watchlist_setup'), row('TSTC', 'no_signal')];
const list = (props: Partial<Parameters<typeof RadarList>[0]> = {}) =>
  render(<RadarList signals={SIGNALS} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} readAt="2026-12-30T22:05:00Z" readToday {...props} />);
const card = () => screen.getByRole('region', { name: 'Setting up' });
const line = () => document.querySelector('[data-fund-line]');

beforeEach(() => {
  installMemoryStorage();
  resetCacheForTests();
  window.history.replaceState(null, '', '/radar');
});
afterEach(cleanup);

describe('what the line may say', () => {
  it('says nothing until the test holds a real result against the fund', () => {
    expect(fundLine(null)).toBeNull();
    expect(fundLine(undefined)).toBeNull();
    expect(fundLine({ bands: [], passMark: 'too_early', waitingOn: null, listBeatFund: false })).toBeNull();
    expect(fundLine(test('too_early', 'too_early'))).toBeNull();
    expect(fundLine(test('too_early', null, 'behind'))).toBeNull();
  });

  it('says nothing while the test still waits on the fund, though no difference shows so far', () => {
    // The live record on 1 January 2027: 7 stretches measured, 94 needed, so Track Record leads with "too early".
    expect(fundLine(testWith('too_early', STILL_WAITING))).toBeNull();
    expect(fundLine(testWith('too_early', STILL_WAITING, { waitingOn: { yardstick: 'index', detectablePct: 3.7, enoughFrom: '2033-09-26', spells: 7, spellsNeeded: 94 } }))).toBeNull();
  });

  it('says behind the fund, and no clear difference once the test can tell', () => {
    expect(fundLine(test('not_passed', 'behind'))).toBe(BEHIND);
    expect(fundLine(testWith('not_passed', against('behind', { enoughFrom: '2033-09-26', spellsNeeded: 94 })))).toBe(BEHIND);
    expect(fundLine(test('not_passed', 'no_clear_difference'))).toBe(NO_DIFFERENCE);
  });

  it('says nothing short of a pass when the first count of setups gave a different mark', () => {
    const first = (passMark: PassMark) => ({ firstCounting: { setups: 40, scan: null, index: null, passMark } });
    expect(fundLine(test('not_passed', 'behind', 'behind', first('passed')))).toBeNull();
    expect(fundLine(test('not_passed', 'no_clear_difference', 'ahead', first('too_early')))).toBeNull();
    // The same mark both ways is no disagreement, and a first count with no mark says nothing either way.
    expect(fundLine(test('not_passed', 'behind', 'behind', first('not_passed')))).toBe(BEHIND);
    expect(fundLine(test('not_passed', 'behind', 'behind', { firstCounting: { setups: 40, scan: null, index: null } }))).toBe(BEHIND);
  });

  it('never says ahead of the fund alone: short of a pass that lead has no line', () => {
    expect(fundLine(test('not_passed', 'ahead', 'behind'))).toBeNull();
    expect(fundLine(test('too_early', 'ahead', 'ahead', { listBeatFund: true }))).toBeNull();
  });

  it('says the verdict\'s own sentence on a pass, with the first count when that differed', () => {
    expect(fundLine(test('passed', 'ahead', 'ahead'))).toBe(VERDICT_SAY.passed);
    const differed = fundLine(test('passed', 'ahead', 'ahead', { firstCounting: { setups: 40, scan: null, index: null, passMark: 'not_passed' } }));
    expect(differed).toBe('Strong setups have beaten the average scanned stock and a Nasdaq-100 fund, after costs, though the score did not pass as the test first counted setups.');
  });
});

describe('the line under the count', () => {
  it('is one link to Track Record, straight after the count', () => {
    list({ fund: BEHIND });
    const link = within(card()).getByRole('link', { name: `${BEHIND.slice(0, -1)}. Open Track Record` });
    expect(link.getAttribute('href')).toBe('/track-record');
    expect(link.textContent).toBe(BEHIND);
    // The count, then the line, then the bar.
    const parts = [...card().children];
    expect(parts.indexOf(line()!)).toBe(1);
    expect(parts[0]!.textContent).toContain('strong');
  });

  it('is not drawn with no result, on Solo, or over the built-in examples', () => {
    list();
    expect(card()).toBeTruthy();
    expect(line()).toBeNull();
    cleanup();
    list({ fund: BEHIND, solo: true });
    expect(line()).toBeNull();
    cleanup();
    list({ fund: BEHIND, signals: SIGNALS.map((signal) => ({ ...signal, sample: true })) });
    expect(line()).toBeNull();
  });

  it('is drawn over a list that mixes real names and examples: the count holds the real ones only', () => {
    list({ fund: BEHIND, signals: [SIGNALS[0]!, { ...SIGNALS[1]!, sample: true }] });
    expect(line()?.textContent).toBe(BEHIND);
  });
});

describe("Today's scan, the whole page", () => {
  const page = async (mode: DashboardData['mode'] = 'supabase') => {
    read.data = { ...demoDashboardData, mode, generatedFrom: mode === 'supabase' ? 'supabase' : 'demo', signals: SIGNALS, latestRun: { ...demoDashboardData.latestRun, status: 'success', finishedAt: new Date().toISOString() } } satisfies DashboardData;
    render(<>{await RadarPage({ searchParams: Promise.resolve({}) })}</>);
  };

  it('reads the kept record and draws its line', async () => {
    await cacheSet(TRACK_RECORD_KEPT, { scoreTest: test('not_passed', 'no_clear_difference') }, 60);
    await page();
    expect(line()?.textContent).toBe(NO_DIFFERENCE);
  });

  it('draws no line with no kept record, with a record that is too early, or away from Lyra\'s own scan', async () => {
    await page();
    expect(card()).toBeTruthy();
    expect(line()).toBeNull();
    cleanup();
    await cacheSet(TRACK_RECORD_KEPT, { scoreTest: test('too_early', 'too_early') }, 60);
    await page();
    expect(line()).toBeNull();
    cleanup();
    await cacheSet(TRACK_RECORD_KEPT, { scoreTest: testWith('too_early', STILL_WAITING) }, 60);
    await page();
    expect(line()).toBeNull();
    cleanup();
    await cacheSet(TRACK_RECORD_KEPT, { scoreTest: null }, 60);
    await page();
    expect(card()).toBeTruthy();
    expect(line()).toBeNull();
    cleanup();
    await cacheSet(TRACK_RECORD_KEPT, { scoreTest: test('not_passed', 'behind') }, 60);
    await page('demo');
    expect(line()).toBeNull();
  });
});
