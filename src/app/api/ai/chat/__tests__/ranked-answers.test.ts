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

import { demoDashboardData } from '@/lib/demo-data';
import { POST } from '../route';

const ask = async (question: string) => {
  mocks.body = { messages: [{ role: 'user', content: question }], ai: { mode: 'free', provider: 'openai', apiKey: '' } };
  return (await (await POST({} as NextRequest)).json()) as { ok: boolean; text: string; suggestions?: string[]; action?: unknown };
};

/** A company with every factor at one place, each read on the same day. */
function company(symbol: string, place: number): CompanyFactors {
  const readings = FACTORS.map((factor): FactorReading => ({ factor, value: place, figures: {}, asOf: '2026-12-30', source: 'A stored source', missing: null }));
  return { symbol, factors: readings.map((reading) => reading.value), readings };
}

beforeEach(() => {
  mocks.answerWith.mockReset();
  mocks.ranking.mockReset();
  const [first] = demoDashboardData.signals;
  mocks.data = {
    ...demoDashboardData,
    mode: 'supabase',
    unavailable: false,
    portfolio: [],
    watchlist: [],
    signals: [{ ...first!, sample: false, symbol: 'MU', companyName: 'Micron Technology' }, { ...first!, sample: false, symbol: 'AMD', companyName: 'Advanced Micro Devices' }],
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

  it('still refuses advice first', async () => {
    const reply = await ask('Which of the best stocks should I buy for the long term?');
    expect(reply.text).toContain('research only');
    expect(mocks.ranking).not.toHaveBeenCalled();
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });
});
