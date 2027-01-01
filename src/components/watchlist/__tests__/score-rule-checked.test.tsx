// @vitest-environment jsdom
/** A score rule says when it was last checked: an account's by its alert scan's time, a Solo one by the prices its score counts. */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WatchTriggers } from '@/components/watchlist/WatchTriggers';
import { demoDashboardData } from '@/lib/demo-data';
import { saveLocalWatchlist } from '@/lib/local-watchlist';
import type { SignalRow, WatchlistRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/use-split-history', () => ({ useSplitHistory: () => () => ({ splits: [] }) }));
vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => false }));

beforeEach(() => installMemoryStorage());
afterEach(() => cleanup());

const checked = (container: HTMLElement, where: '[data-watch-list]' | '[data-watch-table]') =>
  [...container.querySelectorAll(`${where} [data-score-checked]`)].map((line) => line.textContent);

describe('an account rule', () => {
  const row = (more: Partial<WatchlistRow>): WatchlistRow => ({
    ...demoDashboardData.watchlist[0]!, symbol: 'QHF', companyName: 'Made Up Tools', targetBuyZone: null, distanceToTarget: Number.NaN,
    signalScore: 48, targetSignalScore: 60, triggerState: 'not_ready', scanned: true, levelUnchecked: false, ruleReadAt: '2026-12-18T20:32:00Z', ...more,
  });
  const draw = (more: Partial<WatchlistRow> = {}) => render(<WatchTriggers rows={[row(more)]} signals={[]} soloMode={false} />).container;
  const words = 'Score last checked at the scan on Fri 18 Dec, 15:32 New York.';

  it('says the scan that last checked it, on its exchange clock, on the phone and in the table', () => {
    const container = draw();
    expect(checked(container, '[data-watch-list]')).toEqual([words]);
    expect(checked(container, '[data-watch-table]')).toEqual([words]);
  });

  it('gives the time once on the phone when the rule is met, as the line that says so has it', () => {
    const container = draw({ signalScore: 72, triggerState: 'triggered' });
    expect(checked(container, '[data-watch-list]')).toEqual([]);
    expect(container.querySelector('[data-watch-list]')!.textContent).toContain('Alert rule met at the last scan, Fri 18 Dec, 15:32 New York');
  });

  it('claims no check where the scan kept no time, or there is no score', () => {
    for (const more of [{ ruleReadAt: null }, { signalScore: null }, { scanned: false }]) {
      expect(checked(draw(more), '[data-watch-list]')).toEqual([]);
      cleanup();
    }
  });
});

describe('a Solo rule', () => {
  const signal: SignalRow = { ...demoDashboardData.signals[0]!, sample: false, scoredOn: 'daily', scoredDay: '2026-12-17', close: 40, score: 48 };
  const draw = async (signals: SignalRow[]) => {
    saveLocalWatchlist([{ symbol: signal.symbol, targetBuyPrice: 30 }]);
    const { container } = render(<WatchTriggers rows={[]} signals={signals} soloMode />);
    await waitFor(() => expect(container.querySelector('[data-watch-list]')).not.toBeNull());
    return container;
  };

  it('says the last day of prices its score counts', async () => {
    const [line] = checked(await draw([signal]), '[data-watch-list]');
    expect(line).toMatch(/^Score last checked on prices to .*17 Dec.*\.$/);
  });

  it('says nothing for a name with no score, or an example one', async () => {
    expect(checked(await draw([]), '[data-watch-list]')).toEqual([]);
    cleanup();
    expect(checked(await draw([{ ...signal, sample: true }]), '[data-watch-list]')).toEqual([]);
  });
});
