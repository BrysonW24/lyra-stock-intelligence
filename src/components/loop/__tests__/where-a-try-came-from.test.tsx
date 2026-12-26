// @vitest-environment jsdom
/** Test an idea keeps where a try came from: the page's own idea and a message's link are told apart, for Track Record. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const NOW = new Date('2026-12-20T22:00:00Z');
const scanned = (symbol: string) => ({ symbol, status: 'strong_setup', score: 80, close: 118.4, priceChange1d: 1.8, priceDay: '2026-12-18', priceFinal: true, lastUpdated: '2026-12-18T20:30:00Z' });

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/practice/PretendTradeSheet', () => ({ PretendTradeSheet: ({ symbol, cameFrom }: { symbol: string; cameFrom: string }) => <div role="dialog">{`${symbol} from ${cameFrom}`}</div> }));
vi.mock('@/components/track-record/ScoreLabel', () => ({ ScoreLabel: () => null }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => null }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ mode: 'supabase', signals: [scanned('NVDA'), scanned('NWR')], portfolio: [], watchlist: [] }) }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => ({ state: 'none' }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) } }) }));
vi.mock('@/lib/loop/read-idea', async () => {
  const { LOOP_EXAMPLE_IDEA } = await import('@/lib/loop/example');
  return { readTodaysIdea: async () => (LOOP_EXAMPLE_IDEA.state === 'idea' ? { ...LOOP_EXAMPLE_IDEA, idea: { ...LOOP_EXAMPLE_IDEA.idea, symbol: 'NWR' } } : LOOP_EXAMPLE_IDEA) };
});
vi.mock('@/lib/trading/practice-evidence', () => ({ readPracticeEvidence: async () => null }));
vi.mock('@/lib/trading/pretend-trades', async (real) => ({ ...(await real<object>()), readPretendTrades: async () => ({ state: 'none' }) }));
vi.mock('@/lib/trading/trade-splits-read', () => ({ readTradeSplits: vi.fn() }));

import TestAnIdeaPage from '@/app/test-an-idea/page';

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ['a link that named a share', { symbol: 'NVDA' }, 'NVDA from message_link'],
  ["the page's own idea", {}, 'NWR from message'],
])('a try from %s keeps that', async (_, address, kept) => {
  render(await TestAnIdeaPage({ searchParams: Promise.resolve(address) }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try it with pretend money' }));
  expect(screen.getByRole('dialog').textContent).toBe(kept);
});
