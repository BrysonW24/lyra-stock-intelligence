// @vitest-environment jsdom
/** Lyra-ux-ui's picture of 27 Dec 2026: under "Lyra's read" the approve screen printed the stored state, "paper trade eligible". */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TRADE_READINESS_VERDICTS } from '@/lib/ai/agents/registry';
import { PaperBotView } from '../PaperBotView';
import type { BotRun } from '../paper-bot-types';

vi.mock('@/lib/account', () => ({ loadAi: () => ({ provider: 'fixture' }) }));
vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@/lib/request-quote', () => ({
  requestTickerLookup: async (symbol: string) => Response.json({ valid: true, symbol, currency: 'USD', price: 20 }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const order = { id: 'draft-1', symbol: 'MSFT', side: 'buy', quantity: 3, notionalValue: 60 } as const;
const toApprove = (readiness?: string): BotRun => ({
  ok: true, status: 'proposed', token: 'review-one', intent: { ...order, status: 'pending_approval' },
  report: { passed: true, requiresApproval: true }, verdict: readiness ? { readiness } : undefined,
});
const stopped = (readiness?: string): BotRun => ({ ok: true, status: readiness ?? 'blocked_missing_evidence', verdict: readiness ? { readiness } : undefined });

/** The words under "Lyra's read" once this run has come back. */
async function read(run: BotRun) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/trading/paper-account') return Response.json({ positions: [], equity: 500, startingEquity: 500, marketValue: 0, openPositions: 0, closedTrades: 0 });
    if (url === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
    return Response.json(run);
  });
  render(<PaperBotView />);
  await screen.findByText('No practice trades yet.');
  fireEvent.click(screen.getByRole('button', { name: 'Propose a practice trade' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Ticker' }), { target: { value: 'msft' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Shares' }), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review practice trade' }));
  await screen.findByLabelText('Practice trade checks');
  return screen.getByRole('button', { name: /Lyra’s read/ }).textContent;
}

describe("Lyra's read", () => {
  it.each([['paper_trade_eligible', 'Fine to practise'], [undefined, 'Evidence missing']])('says %s in words on the approve screen', async (state, words) => {
    expect(await read(toApprove(state))).toContain(words);
    expect(screen.getByRole('button', { name: 'Approve practice fill' })).toBeTruthy();
  });

  it.each([['research_only', 'Research only'], ['blocked_missing_evidence', 'Blocked: evidence missing'], ['a_state_added_later', 'Evidence missing']])('says %s in words where there is nothing to approve', async (state, words) => {
    expect(await read(stopped(state))).toContain(words);
    expect(screen.queryByRole('button', { name: 'Approve practice fill' })).toBeNull();
  });

  it('prints no stored name for any state the read can give', async () => {
    for (const state of TRADE_READINESS_VERDICTS) {
      expect(await read(stopped(state))).not.toContain(state.replaceAll('_', ' '));
      cleanup();
    }
  });
});
