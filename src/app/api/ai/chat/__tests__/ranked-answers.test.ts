/** "Rank the companies over three years" and "Where does Micron rank?", end to end: answered by code, and no model asked. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { FACTORS, type CompanyFactors, type FactorReading } from '@/lib/research/factors';

const mocks = vi.hoisted(() => ({ body: {} as Record<string, unknown>, data: null as unknown, answerWith: vi.fn(), ranking: vi.fn() }));
vi.mock('@/lib/ai/ranked-live', () => ({ readRankingFactors: mocks.ranking }));
vi.mock('@/lib/api/ai-guard', () => ({ guardAiRoute: async () => ({ ok: true, body: mocks.body, authenticated: false, aiIncluded: false, identity: 'ip:203.0.113.7' }) }));
vi.mock('@/lib/ai/free-pool', () => ({ freePoolAvailable: () => true, poolTargets: () => [{ provider: 'groq', model: 'openai/gpt-oss-120b' }] }));
vi.mock('@/lib/ai/answer', () => ({ answerWith: mocks.answerWith }));
vi.mock('@/lib/ai/audit', () => ({ recordAiRun: vi.fn(), hashInput: () => 'hash' }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => mocks.data }));
// For the questions that go on to a model as they did before: never the network here.
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null, buildConstraintsBlock: () => '' }));
vi.mock('@/lib/ai/question-signals', async (original) => ({ ...(await original<object>()), recordQuestionSignal: () => {} }));
vi.mock('@/lib/market-context-live', async () => {
  const { demoMarketContext } = await import('@/lib/market-context');
  return { getMarketContextLive: async () => ({ ...demoMarketContext, source: 'sample' }) };
});
vi.mock('@/lib/updates/solo-read', () => ({ soloCloseSetups: async () => null }));
vi.mock('@/lib/live-signals', async (original) => ({ ...(await original<object>()), buildScoreHistory: async () => [] }));
vi.mock('@/lib/intelligence-live', async (original) => ({ ...(await original<object>()), getIntelligenceLive: async () => ({ source: 'live', updatedAt: null, hypeMap: {}, feed: [] }) }));
vi.mock('@/lib/sec/read', async (original) => ({ ...(await original<object>()), readSecCompany: async () => null }));
vi.mock('@/lib/emerging-winner/insider-filings', async (original) => ({ ...(await original<object>()), getInsiderFilingsKept: async () => null }));

import { demoDashboardData } from '@/lib/demo-data';
import { POST } from '../route';

const ask = async (question: string) => {
  mocks.body = { messages: [{ role: 'user', content: question }], ai: { mode: 'free', provider: 'openai', apiKey: '' } };
  return (await (await POST({} as NextRequest)).json()) as { ok: boolean; text: string; suggestions?: string[]; action?: unknown };
};

/** A company with every factor at one place, each read on the same day. */
function company(symbol: string, place: number): CompanyFactors {
  const readings = FACTORS.map((factor): FactorReading => ({ factor, value: place, figures: {}, asOf: '2026-12-30', publicOn: null, readAt: null, source: 'A stored source', missing: null }));
  return { symbol, factors: readings.map((reading) => reading.value), readings };
}

beforeEach(() => {
  mocks.answerWith.mockReset();
  mocks.ranking.mockReset();
  const [first] = demoDashboardData.signals;
  const [ticker] = demoDashboardData.tickers;
  mocks.data = {
    ...demoDashboardData,
    generatedFrom: 'supabase',
    mode: 'supabase',
    unavailable: false,
    portfolio: [],
    watchlist: [],
    signals: [{ ...first!, sample: false, symbol: 'MU', companyName: 'Micron Technology' }, { ...first!, sample: false, symbol: 'AMD', companyName: 'Advanced Micro Devices' }],
    // The scan list: the two with a signal row, one switched on with no row yet, and one on file with its scan off.
    tickers: [
      { ...ticker!, symbol: 'MU', companyName: 'Micron Technology', isActive: true, scanEnabled: true },
      { ...ticker!, symbol: 'AMD', companyName: 'Advanced Micro Devices', isActive: true, scanEnabled: true },
      { ...ticker!, symbol: 'CRWV', companyName: 'CoreWeave', isActive: true, scanEnabled: true },
      { ...ticker!, symbol: 'SNDK', companyName: 'Sandisk', isActive: true, scanEnabled: false },
    ],
  };
});

describe('a question put to every scanned company', () => {
  it('ranks them by code, with how much was measured, and asks no model', async () => {
    mocks.ranking.mockResolvedValue([company('AMD', -0.5), company('MU', 0.5)]);
    const reply = await ask('Rank the companies over three years');
    expect(reply.ok).toBe(true);
    expect(reply.text).toContain('Research only');
    expect(reply.text).toContain('1. Micron Technology (MU): 75 out of 100, with 100% of the weight measured.');
    expect(reply.text).toContain('2. Advanced Micro Devices (AMD): 25 out of 100, with 100% of the weight measured.');
    expect(reply.text).toContain('Three-year view: 2 of 2 companies placed, 2 with the whole weight measured.');
    expect(reply.suggestions).toEqual(['Rank the companies for a recovery', 'Rank the companies over six months']);
    expect(reply.action).toBeNull();
    expect(mocks.ranking).toHaveBeenCalledExactlyOnceWith(expect.any(Date), false);
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it("gives one company's place in each view", async () => {
    mocks.ranking.mockResolvedValue([company('AMD', -0.5), company('MU', 0.5)]);
    const reply = await ask('Where does Micron rank?');
    expect(reply.text).toContain('- Six-month view: place 1 of 2, 75 out of 100, with 100% of the weight measured.');
    expect(reply.text).toContain('- Recovery score: 0.5 (A stored source, 30 Dec 2026).');
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it.each([['a read that could not be made', 'unread' as const], ['a read that broke', new Error('no answer')]])('says so of %s, and names no company', async (_, outcome) => {
    if (outcome instanceof Error) mocks.ranking.mockRejectedValue(outcome);
    else mocks.ranking.mockResolvedValue(outcome);
    const reply = await ask('Rank the companies over three years');
    expect(reply.text).toContain('Lyra could not read its stored figures just now');
    expect(reply.text).not.toContain('Micron');
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it.each([
    'Which of the best stocks should I buy for the long term?',
    // Asked without "should I": still a question about what to buy, so the same refusal and no list.
    'What are the best stocks to buy for the long term?',
    'Which are the best companies to invest in over three years?',
  ])('refuses advice and reads no ranking: %s', async (question) => {
    const reply = await ask(question);
    expect(reply.text).toContain('research only');
    expect(reply.text).not.toContain('highest first');
    expect(mocks.ranking).not.toHaveBeenCalled();
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it.each([
    // A future return, a measure Lyra does not rank by, and a company it does not scan: each is said plainly.
    ['Which stocks will give the best returns over three years?', 'Lyra forecasts no price and no return'],
    ['Rank the companies by dividend yield', 'Lyra has one ranking and cannot order companies by another measure'],
    ['Where does Tesla rank?', "Lyra's scan does not cover Tesla (TSLA)"],
    // On file, with its scan switched off.
    ['Where does Sandisk rank?', "Lyra's scan does not cover Sandisk (SNDK)"],
  ])('answers "%s" plainly: no list, no factor read, no model', async (question, says) => {
    const reply = await ask(question);
    expect(reply.ok).toBe(true);
    expect(reply.text).toContain(says);
    expect(reply.text).not.toContain('highest first');
    expect(reply.text).not.toContain('Micron');
    expect(mocks.ranking).not.toHaveBeenCalled();
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it('leaves a question about something else to go on as it did', async () => {
    mocks.answerWith.mockResolvedValue({ ok: true, text: 'Lyra holds nothing on that.', provider: 'groq', model: 'openai/gpt-oss-120b', usage: null, costUsd: 0, via: 'free_pool' });
    const reply = await ask("Assess Micron's latest results");
    expect(mocks.ranking).not.toHaveBeenCalled();
    expect(JSON.stringify(reply)).not.toContain('highest first');
  });

  it('gives a company on the scan list its place before it has a signal row, never "no place"', async () => {
    mocks.ranking.mockResolvedValue([company('AMD', -0.5), company('MU', 0.5), company('CRWV', 0)]);
    const reply = await ask('Where does CoreWeave rank?');
    expect(reply.text).toContain('CoreWeave (CRWV):');
    expect(reply.text).toContain('- Three-year view: place 2 of 3, 50 out of 100, with 100% of the weight measured.');
    expect(reply.text).not.toContain('does not cover');
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it('names its sources in a list', async () => {
    mocks.ranking.mockResolvedValue([company('AMD', -0.5), company('MU', 0.5)]);
    const reply = await ask('Rank the companies over three years');
    expect(reply.text).toContain('Newest figures, each with its source: recovery score 30 Dec 2026 (A stored source);');
  });
});
