/** Ask gives the reasons for a score change that the stock's own page gives: one calculation, made-up figures. */
import { expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { SCORE_RULES_VERSION } from '@/lib/score-model';
import { changeFacts, FACTOR_NAMES, scoreChanges, signedPoints, whyNotSplit } from '@/lib/score-change';
import { comparedPhrase } from '@/lib/score-comparison';
import type { DashboardData, SignalRow } from '@/types/scanner';

const state = vi.hoisted(() => ({ data: null as DashboardData | null }));
vi.mock('@/lib/data', async (original) => ({ ...(await original<typeof import('@/lib/data')>()), getDashboardData: async () => state.data }));

import { buildGrounding, buildSoloDeviceGrounding } from '@/lib/ai/chat-context';
import { figuresOnlyAnswer } from '@/lib/ai/figures-answer';
import { buildLookups, lookupPlan, type LookupReads } from '@/lib/ai/small-company-lookups';
import { readSignals } from '@/lib/ai/tools';

const NOW = new Date('2026-12-12T05:00:00Z');
const row: SignalRow = {
  ...demoDashboardData.signals[0]!, symbol: 'NVDA', companyName: 'Made Up Chips', sample: false, scoredOn: 'daily', scoredDay: '2026-12-11', status: 'no_signal',
  score: 57, scoreDelta: 3, scoreBreakdown: { rsiScore: 20, macdScore: 20, priceLocationScore: 0, trendScore: 12, volumeScore: 5 },
  dailyComparison: {
    symbol: 'NVDA', from: '2026-12-10', to: '2026-12-11', rules: { before: SCORE_RULES_VERSION, after: SCORE_RULES_VERSION },
    before: { rsiScore: 20, macdScore: 12, priceLocationScore: 0, trendScore: 12, volumeScore: 10 },
  },
};
const gapped: SignalRow = { ...row, dailyComparison: null };
const asked = (signal: SignalRow) =>
  buildGrounding({ ...demoDashboardData, portfolio: [], watchlist: [], signals: [signal] }, NOW, undefined, { asked: ['NVDA'] })
    .split('\n').find((line) => line.startsWith('- NVDA: score') && line.includes('Points:'))!;

it('gives every part the page shows as moved, with both days, and nothing else', () => {
  const page = scoreChanges(row)!;
  const moved = page.changes.filter(({ points }) => points !== 0).map(({ key, points }) => `${FACTOR_NAMES[key]} ${signedPoints(points)}`);
  expect(moved).toEqual(['Momentum +8', 'Trading volume -5']);
  const words = `Score change from 2026-12-10 to 2026-12-11: ${moved.join(', ')}`;
  expect(changeFacts(row)).toBe(`${words}.`);
  expect(asked(row)).toContain(`${words}. `);
  expect(asked(row)).toContain('score 57 +3');
});

it('says why a change is not split, and never compares across a missed day', async () => {
  expect(comparedPhrase(gapped)).toBe('score 57, not compared');
  expect(asked(gapped)).toContain('score 57, not compared');
  expect(asked(gapped)).toContain(whyNotSplit(gapped)!);
  expect(asked(gapped)).not.toContain('Score change from');
  state.data = { ...demoDashboardData, signals: [row, { ...gapped, symbol: 'GAPD' }] };
  const read = new Map((await readSignals()).map((one) => [one.symbol, one]));
  expect(read.get('NVDA')).toMatchObject({ scoreChange: '+3', whyScoreChanged: changeFacts(row) });
  expect(read.get('GAPD')).toMatchObject({ scoreChange: 'not compared', whyScoreChanged: whyNotSplit(gapped) });
});

it('says a watched name whose change was left out is not compared, not new', () => {
  const [watched] = demoDashboardData.watchlist;
  const line = (over: object) => buildGrounding({ ...demoDashboardData, mode: 'supabase', portfolio: [], signals: [], watchlist: [{ ...watched!, symbol: 'NVDA', signalScore: 57, scoreDelta: null, ...over }] }, NOW)
    .split('\n').find((one) => one.startsWith('- NVDA: score'));
  expect(line({ changeLeftOut: true })).toContain('score 57, not compared');
  expect(line({})).toContain('score 57, first scan');
});

it('says so on every other line that gives a score: a holding, a book kept on the device, and a small company', () => {
  const [held] = demoDashboardData.portfolio;
  const account = { ...demoDashboardData, mode: 'supabase' as const, watchlist: [], portfolio: [{ ...held!, symbol: 'NVDA' }], signals: [gapped] };
  expect(buildGrounding(account, NOW).split('HOLDINGS')[1]!.split('WATCHLIST')[0]).toContain('score 57, not compared');
  const device = buildSoloDeviceGrounding({ holdings: [{ symbol: 'NVDA', quantity: 2, averageBuyPrice: 100 }], watchlist: [{ symbol: 'NVDA' }] }, account);
  expect(device.match(/score 57, not compared/g)).toHaveLength(2);
  const reads = { reasons: null, contracts: null, filings: null, news: null, accounts: {}, history: null } as unknown as LookupReads;
  const small = { ...gapped, symbol: 'RDW' };
  const looked = buildLookups({ plan: lookupPlan(['How is Redwire read?'], '/tickers/RDW')!, data: { ...account, portfolio: [], signals: [small] }, reads, goalSaved: true, now: NOW });
  expect(JSON.stringify(looked)).toContain('score 57, not compared');
});

it('gives the same parts in the answer written with no model', () => {
  const answer = (signal: SignalRow) => figuresOnlyAnswer('Why did NVDA change?', { ...demoDashboardData, portfolio: [], watchlist: [], signals: [signal] }, null);
  expect(answer(row)).toContain('score 57 (+3: Momentum +8, Trading volume -5)');
  expect(answer(gapped)).toContain('score 57 (not compared)');
});

it('names the rule and the reading behind a part when they were kept, and a stored scan by its time', () => {
  const macd = { ...row, score: 65, scoreDelta: 8, macdHistogram: 0.31, scoreBreakdown: { ...row.scoreBreakdown, volumeScore: 13 } };
  const pair = { ...row.dailyComparison!, before: { ...row.dailyComparison!.before, volumeScore: 13 } };
  const readings = { rsi: 40, macdHistogram: 0.12, distanceFromLow: 3, priceVsSma200: 1, volumeRatio: 1.1 };
  expect(changeFacts({ ...macd, dailyComparison: { ...pair, readings } })).toBe('Score change from 2026-12-10 to 2026-12-11: Momentum +8 (MACD histogram 0.12 to 0.31).');
  const { dailyComparison, ...rest } = row;
  const scan = { ...rest, scoredOn: undefined, scanComparison: { from: '2026-12-11T15:30:00Z', to: '2026-12-11T16:30:00Z', rules: dailyComparison!.rules!, before: dailyComparison!.before } };
  expect(changeFacts(scan)).toContain('from 2026-12-11 15:30 UTC to 2026-12-11 16:30 UTC: Momentum +8');
});

it('says nothing of a change for a sample row or a name with no score', () => {
  expect(changeFacts({ ...row, sample: true })).toBeNull();
  expect(changeFacts({ ...row, score: null, scoreDelta: null })).toBeNull();
});
