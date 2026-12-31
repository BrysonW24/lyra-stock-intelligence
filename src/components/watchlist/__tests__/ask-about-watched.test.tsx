// @vitest-environment jsdom
/**
 * "Ask about this" on an opened Watchlist name (v4-10): one tap to Ask, with nothing to type. It is there only for a
 * signed-in account's own name that the scan reads and has up-to-date figures for, so Ask is given what answers it.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askWatched } from '@/components/chat/card-questions';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import type { SignalRow, WatchlistRow } from '@/types/scanner';

const sent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/launcher-events', async (original) => ({ ...(await original<typeof import('@/lib/launcher-events')>()), openLauncher: sent }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));
vi.mock('@/lib/use-split-history', () => ({ useSplitHistory: () => () => ({ splits: [] }) }));
vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));

const account = { mode: 'supabase' } as const;
const scan = [{ symbol: 'NVDA', companyName: 'NVIDIA' }] as SignalRow[];
const named = (symbol: string, over: Partial<WatchlistRow> = {}) => ({
  id: `row-${symbol}`, symbol, companyName: symbol, category: 'Chips', targetBuyZone: 100, currentPrice: 130, distanceToTarget: 30, signalScore: 50, scoreDelta: 0,
  signalStatus: 'watch', triggerState: 'not_ready', targetSignalScore: 60, rsi: 45, macdHistogram: 0, volumeRatio: 1, alertStatus: '', notes: '',
  explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes: [] }, ...over,
}) as unknown as WatchlistRow;

const question = { card: 'Watchlist', question: 'What is happening with NVDA?', about: 'NVDA' };

/** The list with its first name opened: the phone's row, or the wide table's details. */
function opened(props: Partial<ComponentProps<typeof WatchTriggers>> = {}, form: 'row' | 'table' = 'row') {
  const rows = props.rows ?? [named('NVDA')];
  const { container } = render(<WatchTriggers rows={rows} signals={scan} soloMode={false} page={account} simple={form === 'row'} {...props} />);
  const name = rows[0]!.symbol;
  fireEvent.click(screen.getByRole('button', { name: form === 'row' ? `${name} details` : new RegExp(`^Show RSI.* for ${name}$`) }));
  return container.querySelector<HTMLElement>(form === 'row' ? '[data-watch-list] > li' : '[data-watch-detail]')!;
}

afterEach(() => {
  cleanup();
  sent.mockClear();
});

describe('the question about a watched name', () => {
  it('asks what is happening with it', () => {
    expect(askWatched(account, 'NVDA', scan, true)).toEqual(question);
  });

  it('asks nothing outside the scan, on old figures, or for a list that is not an account\'s', () => {
    expect(askWatched(account, 'ZZZ', scan, true)).toBeNull();
    expect(askWatched(account, 'NVDA', scan, false)).toBeNull();
    for (const page of [{ mode: 'supabase', lookAround: true }, { mode: 'solo' }, { mode: 'demo' }] as const) expect(askWatched(page, 'NVDA', scan, true)).toBeNull();
  });
});

describe('an opened watched name', () => {
  for (const form of ['row', 'table'] as const) {
    it(`ends with its question and hands it to Ask, in the ${form}`, () => {
      const row = opened({}, form);
      const ask = within(row).getByRole('button', { name: /Ask about this/ });
      expect(row.textContent!.endsWith('Ask about thisWhat is happening with NVDA?')).toBe(true);
      expect(ask.closest('a')).toBeNull();
      fireEvent.click(ask);
      expect(sent).toHaveBeenCalledExactlyOnceWith('chat', question);
    });
  }

  it('has none for a name the scan does not read', () => {
    expect(opened({ rows: [named('ZZZ', { scanned: false })] }).textContent).not.toContain('Ask about this');
  });

  it('has none when the name has no new price, or no price at all', () => {
    expect(opened({ late: [{ symbol: 'NVDA', priceDay: '2026-12-01' }] as ComponentProps<typeof WatchTriggers>['late'] }).textContent).not.toContain('Ask about this');
    cleanup();
    expect(opened({ rows: [named('NVDA', { currentPrice: Number.NaN })] }).textContent).not.toContain('Ask about this');
  });

  it('has none for a visitor, on example data, or where the page does not say whose list it is', () => {
    for (const page of [{ mode: 'supabase', lookAround: true }, { mode: 'demo' }, undefined] as const) {
      expect(opened({ page }).textContent).not.toContain('Ask about this');
      cleanup();
    }
  });
});
