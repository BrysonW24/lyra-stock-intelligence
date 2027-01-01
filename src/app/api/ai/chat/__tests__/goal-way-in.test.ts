/**
 * "Where do I set my goal?" in Ask (first-goal-v3.html): answered in code with the page and its link, before any
 * model. The founder asked where to put a goal on 27 Dec 2026 and Home, Account and Ask all had no way in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type { DashboardData } from '@/types/scanner';

const mocks = vi.hoisted(() => ({
  body: {} as Record<string, unknown>,
  data: null as unknown,
  authenticated: false,
  answerWith: vi.fn(),
  closeSetups: null as unknown,
  history: vi.fn(),
}));

vi.mock('@/lib/api/ai-guard', () => ({
  guardAiRoute: async () => ({ ok: true, body: mocks.body, authenticated: mocks.authenticated, aiIncluded: false, identity: 'ip:203.0.113.7' }),
}));
vi.mock('@/lib/ai/free-pool', () => ({
  freePoolAvailable: () => true,
  poolTargets: () => [{ provider: 'groq', model: 'openai/gpt-oss-120b' }],
}));
vi.mock('@/lib/ai/answer', () => ({ answerWith: mocks.answerWith }));
vi.mock('@/lib/ai/audit', () => ({ recordAiRun: vi.fn(), hashInput: () => 'hash' }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null, buildConstraintsBlock: () => '' }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => mocks.data }));
// A company named in a question has its accounts and insider trades read: never from the network in a test.
vi.mock('@/lib/sec/read', async (original) => ({ ...(await original<object>()), readSecCompany: async () => null }));
vi.mock('@/lib/emerging-winner/insider-filings', async (original) => ({ ...(await original<object>()), getInsiderFilingsKept: async () => null }));
vi.mock('@/lib/market-context-live', async () => {
  const { demoMarketContext } = await import('@/lib/market-context');
  return { getMarketContextLive: async () => ({ ...demoMarketContext, source: 'sample' }) };
});
vi.mock('@/lib/updates/solo-read', () => ({ soloCloseSetups: async () => mocks.closeSetups }));
vi.mock('@/lib/live-signals', async (original) => ({ ...(await original<object>()), buildScoreHistory: mocks.history }));

import { demoDashboardData } from '@/lib/demo-data';
import { env } from '@/lib/env';
import { POST } from '../route';

interface Reply {
  ok: boolean;
  text?: string;
  link?: { href: string; label: string };
  suggestions?: string[];
}

const ask = async (question: string): Promise<Reply> => {
  mocks.body = { messages: [{ role: 'user', content: question }], ai: { mode: 'free', provider: 'openai', apiKey: '' } };
  return (await (await POST({} as NextRequest)).json()) as Reply;
};
const accounts = () => Object.assign(env, { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
const solo = () => Object.assign(env, { NEXT_PUBLIC_SUPABASE_URL: undefined, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined });
const was = { url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_ANON_KEY };

beforeEach(() => {
  mocks.data = { ...demoDashboardData, mode: 'solo', portfolio: [], watchlist: [] } as DashboardData;
  mocks.closeSetups = null;
  mocks.authenticated = false;
  mocks.answerWith.mockReset();
  mocks.history.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  Object.assign(env, { NEXT_PUBLIC_SUPABASE_URL: was.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: was.key });
});

describe('Ask, asked where a goal is set', () => {
  it.each(['Where do I set my goal?', 'where do I set my goal', 'How do I set a goal?'])('answers a signed-in reader "%s" with the page and its link, and asks no model', async (question) => {
    accounts();
    mocks.authenticated = true;
    const reply = await ask(question);
    expect(reply.ok).toBe(true);
    expect(reply.link).toEqual({ href: '/goal/set', label: 'Set a goal' });
    expect(reply.text).toContain('Your goal has its own page.');
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it('tells someone signed out that a free account keeps it', async () => {
    accounts();
    const reply = await ask('Where do I set my goal?');
    expect(reply.text).toContain('A goal is kept on an account.');
    expect(reply.link).toEqual({ href: '/auth/signup', label: 'Create a free account' });
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });

  it('says Solo keeps no goal, with no link to a page it does not have', async () => {
    solo();
    const reply = await ask('Where do I set my goal?');
    expect(reply.text).toContain('Solo keeps no goal.');
    expect(reply.link).toBeUndefined();
    expect(mocks.answerWith).not.toHaveBeenCalled();
  });
});
